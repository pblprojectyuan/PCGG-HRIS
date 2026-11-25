function canReviewRequest(user, request, allowSupervisor = false) {
  if (request.status !== 'Pending') return false;
  if (!request.filed_by || !request.filed_by_role || request.filed_by_role === 'Super Administrator') {
    return user.role === 'HR Administrator' &&
      user.emp_id !== request.emp_id && user.emp_id !== request.filed_by;
  }
  return user.role === 'Super Administrator' || user.role === 'HR Administrator' ||
    (allowSupervisor && user.role === 'Department Supervisor' &&
      !!user.department && user.department === request.department);
}

module.exports = { canReviewRequest };
