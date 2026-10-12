function createLeaveBalanceService() {
  async function initializeEmployeeBalances(client, empId, leaveBalances) {
    // Create leave balances - ensure they're set correctly
    const vacationLeave = leaveBalances?.vacation_leave !== undefined ? leaveBalances.vacation_leave : 15;
    const sickLeave = leaveBalances?.sick_leave !== undefined ? leaveBalances.sick_leave : 15;
    await client.query(
      'INSERT INTO leave_balances (emp_id, vacation_leave, sick_leave) VALUES ($1, $2, $3)',
      [empId, vacationLeave, sickLeave]
    );
  }

  async function updateEmployeeBalances(client, empId, leaveBalances) {
    await client.query(
      `UPDATE leave_balances SET
        vacation_leave = COALESCE($2, vacation_leave),
        sick_leave = COALESCE($3, sick_leave),
        updated_at = NOW()
       WHERE emp_id = $1`,
      [empId, leaveBalances.vacation_leave, leaveBalances.sick_leave]
    );
  }

  return { initializeEmployeeBalances, updateEmployeeBalances };
}

module.exports = { createLeaveBalanceService };
