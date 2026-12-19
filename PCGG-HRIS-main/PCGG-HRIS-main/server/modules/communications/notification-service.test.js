const { createNotificationService } = require('./notification-service');

const employee = { emp_id: 'EMP-1', role: 'Regular Employee' };
const hr = { emp_id: 'HR-1', role: 'HR Administrator' };

describe('notification service', () => {
  let pool;
  let service;
  beforeEach(() => {
    pool = { query: jest.fn().mockResolvedValue({ rows: [{ count: 0 }], rowCount: 0 }) };
    service = createNotificationService(pool);
  });

  describe('scoping (a user only ever touches their own rows)', () => {
    test('list filters by the signed-in emp_id and hides dismissed rows', async () => {
      await service.list(employee, { status: 'unread', category: 'leave', priority: 'high', page: '2', per_page: '5' });
      const [sql, params] = pool.query.mock.calls[0];
      expect(sql).toContain('n.emp_id = $1');
      expect(sql).toContain('n.dismissed_at IS NULL');
      expect(sql).toContain('n.is_read = FALSE');
      expect(params).toEqual(['EMP-1', 'leave', 'high']);
      const listCall = pool.query.mock.calls[1];
      expect(listCall[1]).toEqual(['EMP-1', 'leave', 'high', 5, 5]);
    });

    test('caps the page size and rejects unknown filters', async () => {
      await service.list(employee, { per_page: '9999' });
      expect(pool.query.mock.calls[1][1].slice(-2)).toEqual([50, 0]);
      await expect(service.list(employee, { category: 'x; DROP' })).rejects.toMatchObject({ status: 400 });
      await expect(service.list(employee, { priority: 'nope' })).rejects.toMatchObject({ status: 400 });
      await expect(service.list(employee, { status: 'archived' })).rejects.toMatchObject({ status: 400 });
    });

    test('mark read / unread / dismiss only match the caller\'s own row (another user\'s id is a 404)', async () => {
      pool.query.mockResolvedValue({ rows: [], rowCount: 0 });
      await expect(service.setRead(employee, '99', true)).rejects.toMatchObject({ status: 404 });
      await expect(service.dismiss(employee, '99')).rejects.toMatchObject({ status: 404 });
      for (const [sql, params] of pool.query.mock.calls) {
        expect(sql).toContain('emp_id = $');
        expect(params).toContain('EMP-1');
      }
    });

    test('rejects ids that are not plain integers before touching the database', async () => {
      await expect(service.setRead(employee, "1 OR 1=1", true)).rejects.toMatchObject({ status: 404 });
      await expect(service.dismiss(employee, '../x')).rejects.toMatchObject({ status: 404 });
      expect(pool.query).not.toHaveBeenCalled();
    });

    test('mark all read touches only the caller\'s unread rows and reports the new count', async () => {
      pool.query
        .mockResolvedValueOnce({ rowCount: 3 })
        .mockResolvedValueOnce({ rows: [{ count: 0 }] });
      const result = await service.markAllRead(employee, { category: 'leave' });
      expect(result).toEqual({ updated: 3, unread_count: 0 });
      const [sql, params] = pool.query.mock.calls[0];
      expect(sql).toContain('emp_id = $1 AND is_read = FALSE AND dismissed_at IS NULL');
      expect(params).toEqual(['EMP-1', 'leave']);
    });

    test('setRead returns the refreshed unread count', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [{ id: 7, title: 'T', is_read: true }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [{ count: 4 }] });
      expect(await service.setRead(employee, '7', true)).toMatchObject({ id: 7, is_read: true, unread_count: 4 });
    });
  });
  describe('sending', () => {
    test('notifyUsers skips excluded people and inserts one row each with a dedupe key', async () => {
      pool.query.mockResolvedValue({ rows: [{ id: 1 }] });
      const sent = await service.notifyUsers(pool, ['A', 'B', 'A'], {
        category: 'leave', title: 'T', message: 'M', action_url: '/leave', dedupe_key: 'evt:1',
      }, { exclude: ['B'] });
      expect(sent).toBe(1);
      const [sql, params] = pool.query.mock.calls[0];
      expect(sql).toContain('ON CONFLICT DO NOTHING');
      expect(sql).toContain('u.is_active = TRUE');
      expect(params[0]).toEqual(['A']);
      expect(params).toContain('evt:1');
    });

    test('sends to nobody when every recipient is excluded', async () => {
      expect(await service.notifyUsers(pool, ['A'], { title: 'T', message: 'M' }, { exclude: ['A'] })).toBe(0);
      expect(pool.query).not.toHaveBeenCalled();
    });

    test.each(['https://evil.example/x', '//evil.example', '/ok\\..', 'javascript:alert(1)'])(
      'refuses an off-site link %s', async (url) => {
        await expect(service.notifyUser(pool, 'A', { title: 'T', message: 'M', action_url: url }))
          .rejects.toMatchObject({ status: 400 });
      });

    test('requires a title and a message', async () => {
      await expect(service.notifyUser(pool, 'A', { title: ' ', message: 'M' })).rejects.toMatchObject({ status: 400 });
    });

    test('notifyRole ignores unknown roles and adds department supervisors only when asked', async () => {
      pool.query.mockResolvedValue({ rows: [] });
      await service.notifyRole(pool, ['Wizard'], { title: 'T', message: 'M' });
      expect(pool.query).not.toHaveBeenCalled();
      await service.notifyRole(pool, ['HR Administrator'], { title: 'T', message: 'M' }, { supervisorsOf: 'IT', exclude: ['E'] });
      const [, params] = pool.query.mock.calls[0];
      expect(params.slice(0, 3)).toEqual([['HR Administrator'], 'IT', ['E']]);
    });
  });

  describe('broadcast (HR only)', () => {
    test.each(['Regular Employee', 'Department Supervisor', 'Payroll Officer', 'Finance / Auditor'])(
      '%s cannot broadcast', async (role) => {
        await expect(service.broadcast({ emp_id: 'X', role }, { title: 'T', message: 'M' }))
          .rejects.toMatchObject({ status: 403 });
        expect(pool.query).not.toHaveBeenCalled();
      });

    test('HR can broadcast to everyone, by role or by department, and it is audited', async () => {
      pool.query.mockResolvedValue({ rows: [{ id: 1 }, { id: 2 }] });
      expect(await service.broadcast(hr, { title: 'T', message: 'M' })).toEqual({ sent: 2 });
      expect(await service.broadcast(hr, { title: 'T', message: 'M', audience: 'roles', roles: ['Payroll Officer'] })).toEqual({ sent: 2 });
      expect(await service.broadcast(hr, { title: 'T', message: 'M', audience: 'department', department: 'IT' })).toEqual({ sent: 2 });
      const audits = pool.query.mock.calls.filter(([sql]) => sql.includes('NOTIFICATION_BROADCAST'));
      expect(audits).toHaveLength(3);
    });

    test('validates the audience and roles', async () => {
      await expect(service.broadcast(hr, { title: 'T', message: 'M', audience: 'roles', roles: ['Wizard'] })).rejects.toMatchObject({ status: 400 });
      await expect(service.broadcast(hr, { title: 'T', message: 'M', audience: 'department' })).rejects.toMatchObject({ status: 400 });
      await expect(service.broadcast(hr, { title: 'T', message: 'M', audience: 'moon' })).rejects.toMatchObject({ status: 400 });
      await expect(service.broadcast(hr, { title: '', message: 'M' })).rejects.toMatchObject({ status: 400 });
    });
  });

  describe('per-module unread counts and resolving reviews', () => {
    test('unread modules are grouped by category and link, scoped to the caller and bounded', async () => {
      pool.query.mockResolvedValueOnce({ rows: [{ category: 'leave', action_url: '/leave', count: 2 }, { category: 'system', action_url: '', count: 1 }] });
      const rows = await service.unreadModules(employee);
      const [sql, params] = pool.query.mock.calls[0];
      expect(sql).toContain('emp_id = $1');
      expect(sql).toContain('is_read = FALSE');
      expect(sql).toContain('dismissed_at IS NULL');
      expect(sql).toContain('GROUP BY category, action_url');
      expect(sql).toContain('LIMIT 50');
      expect(params).toEqual(['EMP-1']);
      expect(rows).toEqual([{ category: 'leave', action_url: '/leave', count: 2 }, { category: 'system', action_url: null, count: 1 }]);
    });

    test('list includes unread_modules', async () => {
      const result = await service.list(employee, {});
      expect(result).toHaveProperty('unread_modules');
    });

    test('resolving a request marks only its pending-review notices as read, with bound parameters', async () => {
      pool.query.mockResolvedValueOnce({ rows: [], rowCount: 3 });
      await expect(service.resolveRequestReviews(pool, 'leave', 42)).resolves.toBe(3);
      const [sql, params] = pool.query.mock.calls[0];
      expect(sql).toContain('UPDATE notifications SET is_read = TRUE');
      expect(sql).toContain("dedupe_key LIKE '%:review'");
      expect(sql).toContain("metadata->>'kind' = $1");
      expect(params).toEqual(['leave', '42']);
      await expect(service.resolveRequestReviews(pool, 'leave', null)).resolves.toBe(0);
      expect(pool.query).toHaveBeenCalledTimes(1);
    });
  });
});
