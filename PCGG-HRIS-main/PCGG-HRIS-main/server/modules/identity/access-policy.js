const {
  ACCOUNT_ROLES, PRIVILEGED_ROLES, APPLICANT_ROLE, ALL_ROLES,
} = require('./account-roles');

// Hubs are access areas of the product, not business contexts. Identity decides
// which roles may enter each hub; each bounded context still enforces its own
// domain rules at its service boundary.
const HUBS = Object.freeze({
  ADMIN: 'admin',
  EMPLOYEE: 'employee',
  APPLICANT: 'applicant',
});

// Privileged roles also use employee self-service, so they belong to both hubs.
const HUB_ROLES = Object.freeze({
  [HUBS.ADMIN]: PRIVILEGED_ROLES,
  [HUBS.EMPLOYEE]: ACCOUNT_ROLES,
  [HUBS.APPLICANT]: Object.freeze([APPLICANT_ROLE]),
});

function isKnownRole(role) {
  return ALL_ROLES.includes(role);
}

function isStaffRole(role) {
  return ACCOUNT_ROLES.includes(role);
}

function isPrivilegedRole(role) {
  return PRIVILEGED_ROLES.includes(role);
}

function isApplicantRole(role) {
  return role === APPLICANT_ROLE;
}

function canAccessHub(role, hub) {
  return Boolean(HUB_ROLES[hub] && HUB_ROLES[hub].includes(role));
}

function hubsForRole(role) {
  return Object.values(HUBS).filter(hub => canAccessHub(role, hub));
}

module.exports = {
  HUBS,
  HUB_ROLES,
  isKnownRole,
  isStaffRole,
  isPrivilegedRole,
  isApplicantRole,
  canAccessHub,
  hubsForRole,
};
