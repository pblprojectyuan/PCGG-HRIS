const SALARY_CSV_MAX_BYTES = 1024 * 1024;
const SALARY_CSV_MAX_ROWS = 1000;
const SALARY_CSV_MAX_RECORD_BYTES = 16 * 1024;

function resourceLimitError(message) {
  const error = new Error(message);
  error.status = 413;
  error.code = 'RESOURCE_LIMIT';
  return error;
}

function boundedRows(rows, maximum, label) {
  if (rows.length > maximum) {
    throw resourceLimitError(`${label} exceeds ${maximum} rows. Please narrow your filters.`);
  }
  return rows;
}

module.exports = {
  SALARY_CSV_MAX_BYTES,
  SALARY_CSV_MAX_ROWS,
  SALARY_CSV_MAX_RECORD_BYTES,
  resourceLimitError,
  boundedRows,
};
