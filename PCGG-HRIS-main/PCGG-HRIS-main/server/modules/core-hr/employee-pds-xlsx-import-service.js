const { sanitizePDS, checkEmail } = require('../../utils/pdsValidation');
const { createPdsXlsxParser } = require('./pds-xlsx-parser');

function toEmployeePds(document) {
  const personal = document.personal || {};
  const family = document.family || {};
  const address = source => source && ({
    house_no: source.house_no,
    street: source.street,
    subdivision: source.subdivision,
    barangay: source.barangay,
    city_municipality: source.city,
    province: source.province,
    zip_code: source.zip,
  });
  return {
    middle_name: personal.middle_name,
    name_extension: personal.name_extension,
    date_of_birth: personal.date_of_birth,
    place_of_birth: personal.place_of_birth,
    sex: personal.sex,
    civil_status: personal.civil_status,
    civil_status_other: personal.civil_status_other,
    height_cm: personal.height_m == null ? null : Number(personal.height_m) * 100,
    weight_kg: personal.weight_kg,
    blood_type: personal.blood_type,
    umid_id: personal.umid_no,
    pagibig_id: personal.pagibig_no,
    philhealth_no: personal.philhealth_no,
    philsys_no: personal.philsys_no,
    tin_no: personal.tin_no,
    agency_employee_no: personal.agency_employee_no,
    citizenship: personal.dual_citizenship ? 'Dual Citizenship' : (personal.citizenship || 'Filipino'),
    dual_citizenship_type: personal.citizenship_by,
    dual_citizenship_country: personal.dual_citizenship_country,
    residential_address: address(document.residential_address),
    permanent_address: address(document.permanent_address),
    telephone_no: personal.telephone_no,
    mobile_no: personal.mobile_no,
    spouse: family.spouse,
    father: family.father,
    mother: family.mother && {
      surname: family.mother.maiden_surname,
      first_name: family.mother.first_name,
      middle_name: family.mother.middle_name,
    },
    children: document.children?.map(child => ({ name: child.name, date_of_birth: child.date_of_birth })) || [],
    education: document.education?.map(row => ({
      level: row.level, school: row.school, course: row.course,
      from_year: row.from, to_year: row.to, units_earned: row.highest_level_units,
      year_graduated: row.year_graduated, scholarship: row.honors,
    })) || [],
    eligibility: document.eligibility?.map(row => ({
      eligibility_name: row.name, rating: row.rating, exam_date: row.exam_date,
      exam_place: row.exam_place, license_number: row.license_no,
      license_validity: row.license_valid_until,
    })) || [],
    work_experience: document.work_experience?.map(row => ({
      from_date: row.from, to_date: row.to, position_title: row.position,
      department_agency: row.employer, monthly_salary: row.monthly_salary,
      salary_grade: row.salary_grade_step, status_of_appointment: row.appointment_status,
      govt_service: row.government_service === true ? 'Yes' : 'No', current: row.current || false,
    })) || [],
    learning_development: document.learning_development?.map(row => ({
      title: row.title, from_date: row.from, to_date: row.to, num_hours: row.hours,
      ld_type: row.type, conducted_by: row.sponsor,
    })) || [],
    voluntary_work: document.voluntary_work?.map(row => ({
      organization: row.organization, from_date: row.from, to_date: row.to,
      num_hours: row.hours, position_nature: row.position,
    })) || [],
    skills: document.other_info?.skills_hobbies || [],
    non_academic_distinctions: document.other_info?.distinctions || [],
    memberships: document.other_info?.memberships || [],
    questions: Object.fromEntries(Object.entries(document.questions || {}).map(([key, answer]) => [
      key.toLowerCase(), {
        answer: answer === true ? 'Yes' : answer === false ? 'No' : undefined,
        details: document.question_details?.[key]?.details,
        date_filed: document.question_details?.[key]?.date_filed,
        status: document.question_details?.[key]?.status,
      },
    ])),
    references: document.references || [],
    government_id: {
      id_type: document.declaration?.gov_id_type,
      id_number: document.declaration?.gov_id_no,
      date_place_issuance: document.declaration?.gov_id_issuance,
      date_accomplished: document.declaration?.date_accomplished,
    },
  };
}

function createEmployeePdsXlsxImportService(xlsx) {
  const parser = createPdsXlsxParser(xlsx);

  function parseBuffer(buffer, fileName) {
    const document = parser.parse(buffer);
    const sourcePersonal = document.personal || {};
    const rawPds = toEmployeePds(document);
    const { pds, changes } = sanitizePDS(rawPds);
    const employee = {
      first_name: sourcePersonal.first_name || '',
      last_name: sourcePersonal.surname || '',
      email: sourcePersonal.email || '',
      date_of_birth: sourcePersonal.date_of_birth || '',
      agency_employee_no: sourcePersonal.agency_employee_no || '',
    };
    const warnings = [...changes];
    if (!employee.first_name) warnings.push('First name is missing.');
    if (!employee.last_name) warnings.push('Surname is missing.');
    if (!employee.email) warnings.push('PDS email is missing; enter an account email during review.');
    else {
      try { checkEmail(employee.email); } catch (error) { warnings.push(error.message); }
    }
    return { file_name: fileName, employee, pds, document, warnings };
  }

  return { parseBuffer, parseDocument: parser.parse };
}

module.exports = { createEmployeePdsXlsxImportService, toEmployeePds };