const { sendError, INTERNAL_MESSAGE } = require('./http-errors');

function res() {
  const r = { statusCode: 0, body: null };
  r.status = code => { r.statusCode = code; return r; };
  r.json = body => { r.body = body; return r; };
  return r;
}

test('4xx errors keep their message', () => {
  const out = sendError(res(), Object.assign(new Error('Announcement not found.'), { status: 404 }), 'GET /x');
  expect(out.statusCode).toBe(404);
  expect(out.body).toEqual({ error: 'Announcement not found.' });
});

test('anything else is a generic 500 and never leaks the message', () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const out = sendError(res(), new Error('relation "secret_table" does not exist'), 'GET /x');
  expect(out.statusCode).toBe(500);
  expect(out.body).toEqual({ error: INTERNAL_MESSAGE });
  expect(log).toHaveBeenCalled();
  log.mockRestore();
});
