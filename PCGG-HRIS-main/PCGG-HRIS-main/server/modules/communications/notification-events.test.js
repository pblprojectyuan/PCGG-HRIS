const { createDomainEventBus } = require('../events/domain-event-bus');
const { registerNotificationHandlers, createNotificationEventHandlers } = require('./notification-events');

function setup(owner = { emp_id: 'EMP-1', first_name: 'Ana', last_name: 'Cruz', department: 'IT' }) {
  const pool = { query: jest.fn().mockResolvedValue({ rows: [owner] }) };
  const service = {
    notifyUser: jest.fn().mockResolvedValue(1),
    notifyRole: jest.fn().mockResolvedValue(1),
    notifyDepartment: jest.fn().mockResolvedValue(1),
    notifyAll: jest.fn().mockResolvedValue(1),
    resolveRequestReviews: jest.fn().mockResolvedValue(0),
  };
  return { pool, service, handlers: createNotificationEventHandlers({ pool, service }) };
}
const event = (type, payload) => ({ event_id: 'evt-1', event_type: type, payload });

describe('notification event matrix', () => {
  test('leave filed by the employee goes to HR reviewers (not the employee, not the filer)', async () => {
    const { service, handlers } = setup();
    await handlers.handle(event('request.leave.filed', {
      request_id: 5, emp_id: 'EMP-1', filed_by: 'EMP-1', filed_by_role: 'Regular Employee', actor_emp_id: 'EMP-1', label: 'Vacation Leave',
    }));
    const [, roles, input, options] = service.notifyRole.mock.calls[0];
    expect(roles).toEqual(['HR Administrator', 'Super Administrator']);
    expect(input).toMatchObject({ category: 'leave', priority: 'normal', action_url: '/leave', dedupe_key: 'evt-1:review' });
    expect(options.exclude).toEqual(['EMP-1', 'EMP-1', 'EMP-1']);
    expect(options.supervisorsOf).toBeNull();
    expect(service.notifyUser).not.toHaveBeenCalled();
  });

  test('a request filed by a Super Administrator is reviewed by HR Administrators only', async () => {
    const { service, handlers } = setup();
    await handlers.handle(event('request.overtime.filed', { request_id: 1, emp_id: 'EMP-1', filed_by: 'SA-1', filed_by_role: 'Super Administrator', actor_emp_id: 'SA-1' }));
    expect(service.notifyRole.mock.calls[0][1]).toEqual(['HR Administrator']);
  });

  test('pass slips also reach the employee\'s department supervisors; overtime does not', async () => {
    const slip = setup();
    await slip.handlers.handle(event('request.pass_slip.filed', { request_id: 1, emp_id: 'EMP-1', filed_by: 'EMP-1', filed_by_role: 'Regular Employee', actor_emp_id: 'EMP-1' }));
    expect(slip.service.notifyRole.mock.calls[0][3].supervisorsOf).toBe('IT');
    const ot = setup();
    await ot.handlers.handle(event('request.overtime.filed', { request_id: 1, emp_id: 'EMP-1', filed_by: 'EMP-1', filed_by_role: 'Regular Employee', actor_emp_id: 'EMP-1' }));
    expect(ot.service.notifyRole.mock.calls[0][3].supervisorsOf).toBeNull();
  });

  test('when HR files on someone\'s behalf the employee is told too', async () => {
    const { service, handlers } = setup();
    await handlers.handle(event('request.dtr_correction.filed', { request_id: 2, emp_id: 'EMP-1', filed_by: 'HR-1', filed_by_role: 'HR Administrator', actor_emp_id: 'HR-1' }));
    expect(service.notifyUser).toHaveBeenCalledWith(expect.anything(), 'EMP-1', expect.objectContaining({ dedupe_key: 'evt-1:owner' }));
  });

  test('reviewed requests notify only the owner; a rejection is high priority and carries remarks', async () => {
    const { service, handlers } = setup();
    await handlers.handle(event('request.leave.reviewed', { request_id: 5, emp_id: 'EMP-1', status: 'Rejected', remarks: 'No credits', actor_emp_id: 'HR-1' }));
    expect(service.notifyRole).not.toHaveBeenCalled();
    const [, empId, input] = service.notifyUser.mock.calls[0];
    expect(empId).toBe('EMP-1');
    expect(input).toMatchObject({ priority: 'high', title: 'Your leave application was rejected' });
    expect(input.message).toContain('No credits');
  });

  test('approval is normal priority', async () => {
    const { service, handlers } = setup();
    await handlers.handle(event('request.overtime.reviewed', { request_id: 5, emp_id: 'EMP-1', status: 'Approved', actor_emp_id: 'HR-1' }));
    expect(service.notifyUser.mock.calls[0][2].priority).toBe('normal');
  });

  test('cancelling: the owner informs reviewers (low); someone else informs the owner (high)', async () => {
    const own = setup();
    await own.handlers.handle(event('request.leave.cancelled', { request_id: 1, emp_id: 'EMP-1', actor_emp_id: 'EMP-1', filed_by: 'EMP-1', filed_by_role: 'Regular Employee' }));
    expect(own.service.notifyRole.mock.calls[0][2].priority).toBe('low');
    const other = setup();
    await other.handlers.handle(event('request.leave.cancelled', { request_id: 1, emp_id: 'EMP-1', actor_emp_id: 'HR-1' }));
    expect(other.service.notifyUser.mock.calls[0][2].priority).toBe('high');
  });

  test('a published announcement goes to everyone, or to one department, except its author, once per announcement', async () => {
    const all = setup();
    await all.handlers.handle(event('announcement.published', { announcement_id: 'MEMO1', title: 'Office closed', announcement_type: 'Memorandum', priority: 'Urgent', target_audience: 'All Employees', actor_emp_id: 'HR-1' }));
    expect(all.service.notifyAll.mock.calls[0][1]).toMatchObject({ priority: 'urgent', dedupe_key: 'announcement:MEMO1', action_url: '/announcements' });
    expect(all.service.notifyAll.mock.calls[0][2]).toEqual({ exclude: ['HR-1'] });
    const dept = setup();
    await dept.handlers.handle(event('announcement.published', { announcement_id: 'MEMO2', title: 'x', target_audience: 'Department', department: 'IT' }));
    expect(dept.service.notifyDepartment.mock.calls[0][1]).toBe('IT');
  });

  test('reviewing or cancelling a request resolves its pending-review notices first; filing does not', async () => {
    const { pool, service, handlers } = setup();
    await handlers.handle(event('request.leave.filed', { request_id: 9, emp_id: 'EMP-1', filed_by: 'EMP-1', filed_by_role: 'Regular Employee' }));
    expect(service.resolveRequestReviews).not.toHaveBeenCalled();
    await handlers.handle(event('request.leave.reviewed', { request_id: 9, emp_id: 'EMP-1', status: 'Approved' }));
    expect(service.resolveRequestReviews).toHaveBeenCalledWith(pool, 'leave', 9);
    await handlers.handle(event('request.overtime.cancelled', { request_id: 3, emp_id: 'EMP-1', actor_emp_id: 'EMP-1' }));
    expect(service.resolveRequestReviews).toHaveBeenLastCalledWith(pool, 'overtime', 3);
    // The owner's cancellation notice to reviewers is created after the old ones are resolved.
    expect(service.resolveRequestReviews.mock.invocationCallOrder.at(-1)).toBeLessThan(service.notifyRole.mock.invocationCallOrder.at(-1));
  });

  test('registers one handler per event type and unregisters cleanly', async () => {
    const bus = createDomainEventBus();
    const { pool, service } = setup();
    const off = registerNotificationHandlers(bus, { pool, service });
    expect(bus.eventTypes()).toEqual(expect.arrayContaining(['request.leave.filed', 'request.pass_slip.reviewed', 'announcement.published']));
    await bus.dispatch(event('request.leave.reviewed', { request_id: 1, emp_id: 'EMP-1', status: 'Approved' }));
    expect(service.notifyUser).toHaveBeenCalled();
    off();
    expect(bus.eventTypes()).toEqual([]);
  });
});
