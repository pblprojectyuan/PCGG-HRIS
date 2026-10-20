const { createPromotionService } = require('./promotion-service');

const user = { emp_id: 'HR-1' };

describe('Core HR promotion service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createPromotionService(pool);
  });

  test('lists tracks, gets one track or null, and lists paths from a position', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 1 }] })
      .mockResolvedValueOnce({ rows: [{ id: 1 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 2 }] });

    await expect(service.listTracks()).resolves.toEqual([{ id: 1 }]);
    await expect(service.getTrack('1')).resolves.toEqual({ id: 1 });
    await expect(service.getTrack('2')).resolves.toBeNull();
    await expect(service.listFromPosition('7')).resolves.toEqual([{ id: 2 }]);
    expect(pool.query.mock.calls[3][1]).toEqual(['7']);
  });

  describe('createTrack', () => {
    const body = { from_position_id: 1, to_position_id: 2, required_certifications: ['A'] };

    test('creates a track and audits it', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [{ title: 'From', grade: 10 }] })
        .mockResolvedValueOnce({ rows: [{ title: 'To', grade: 12 }] })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ id: 9 }] })
        .mockResolvedValueOnce({ rows: [] });

      await expect(service.createTrack(user, body)).resolves.toEqual({ id: 9 });

      const insertParams = pool.query.mock.calls[3][1];
      expect(insertParams[0]).toMatch(/^REQ\d{1,10}$/);
      expect(insertParams[5]).toBe('["A"]');
      expect(insertParams[3]).toBeNull();
      expect(pool.query.mock.calls[4][1][0]).toBe('CREATE_PROMOTION_TRACK');
    });

    test('rejects missing positions', async () => {
      pool.query.mockResolvedValueOnce({ rows: [] });
      await expect(service.createTrack(user, body))
        .rejects.toMatchObject({ status: 400, message: expect.stringContaining('source position (ID: 1)') });

      pool.query.mockResolvedValueOnce({ rows: [{ grade: 1 }] }).mockResolvedValueOnce({ rows: [] });
      await expect(service.createTrack(user, body))
        .rejects.toMatchObject({ status: 400, message: expect.stringContaining('target position (ID: 2)') });
    });

    test('requires the target grade to be higher', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [{ grade: 12 }] })
        .mockResolvedValueOnce({ rows: [{ grade: 12 }] });

      await expect(service.createTrack(user, body))
        .rejects.toMatchObject({ status: 400, message: expect.stringContaining('SG 12, but target position is SG 12') });
    });

    test('rejects a duplicate pair with 409', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [{ title: 'From', grade: 10 }] })
        .mockResolvedValueOnce({ rows: [{ title: 'To', grade: 12 }] })
        .mockResolvedValueOnce({ rows: [{ id: 1 }] });

      await expect(service.createTrack(user, body))
        .rejects.toMatchObject({ status: 409, message: expect.stringContaining('from "From" to "To"') });
    });
  });

  describe('updateTrack', () => {
    test('404s when missing', async () => {
      pool.query.mockResolvedValueOnce({ rows: [] });
      await expect(service.updateTrack(user, '1', {})).rejects.toMatchObject({ status: 404 });
    });

    test('updates without position validation when positions are unchanged', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [{ id: 1 }] })
        .mockResolvedValueOnce({ rows: [{ id: 1, education: 'BS' }] })
        .mockResolvedValueOnce({ rows: [] });

      await expect(service.updateTrack(user, '1', { education: 'BS' })).resolves.toEqual({ id: 1, education: 'BS' });
      expect(pool.query).toHaveBeenCalledTimes(3);
      const auditParams = pool.query.mock.calls[2][1];
      expect(auditParams[0]).toBe('UPDATE_PROMOTION_TRACK');
      expect(auditParams[3]).toBe('HR-1');
      expect(JSON.parse(auditParams[4])).toEqual({ updated_fields: ['education'] });
    });

    test('validates changed positions: missing, grade, duplicate', async () => {
      const track = { id: 1, from_position_id: 1, to_position_id: 2 };

      pool.query
        .mockResolvedValueOnce({ rows: [track] })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ grade: 5 }] });
      await expect(service.updateTrack(user, '1', { to_position_id: 3 }))
        .rejects.toMatchObject({ status: 400, message: expect.stringContaining('One or both') });

      pool.query
        .mockResolvedValueOnce({ rows: [track] })
        .mockResolvedValueOnce({ rows: [{ grade: 9 }] })
        .mockResolvedValueOnce({ rows: [{ grade: 5 }] });
      await expect(service.updateTrack(user, '1', { to_position_id: 3 }))
        .rejects.toMatchObject({ status: 400, message: expect.stringContaining('higher salary grade') });

      pool.query
        .mockResolvedValueOnce({ rows: [track] })
        .mockResolvedValueOnce({ rows: [{ title: 'F', grade: 5 }] })
        .mockResolvedValueOnce({ rows: [{ title: 'T', grade: 9 }] })
        .mockResolvedValueOnce({ rows: [{ id: 4 }] });
      await expect(service.updateTrack(user, '1', { to_position_id: 3 }))
        .rejects.toMatchObject({ status: 409 });
    });
  });

  describe('removeTrack', () => {
    test('404s when missing', async () => {
      pool.query.mockResolvedValueOnce({ rows: [] });
      await expect(service.removeTrack(user, '1')).rejects.toMatchObject({ status: 404 });
    });

    test('deletes and audits', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [{ id: 1 }] })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [] });

      await service.removeTrack(user, '1');
      expect(pool.query.mock.calls[1][0]).toContain('DELETE FROM promotion_requirements');
      expect(pool.query.mock.calls[2][1][0]).toBe('DELETE_PROMOTION_TRACK');
    });

    test('a failing audit write does not fail the delete', async () => {
      const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
      pool.query
        .mockResolvedValueOnce({ rows: [{ id: 1 }] })
        .mockResolvedValueOnce({ rows: [] })
        .mockRejectedValueOnce(new Error('audit down'));

      await expect(service.removeTrack(user, '1')).resolves.toBeUndefined();
      spy.mockRestore();
    });
  });
});
