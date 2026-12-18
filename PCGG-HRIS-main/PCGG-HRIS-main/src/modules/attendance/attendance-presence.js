// Which attendance statuses mean the employee attended. WFH clock-ins are stored as
// "Work From Home", so every "days present" count must include it.
export const WFH_STATUS = 'Work From Home'

/** Attended at all: on time, late, or working from home. */
export function isAttendedStatus(status) {
  return status === 'Present' || status === 'Late' || status === WFH_STATUS
}

/** Attended and not late (the "Present" tally, with late arrivals counted separately). */
export function isOnTimeStatus(status) {
  return status === 'Present' || status === WFH_STATUS
}
