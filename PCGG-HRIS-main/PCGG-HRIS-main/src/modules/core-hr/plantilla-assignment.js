export function applyPlantillaSelection(form, item) {
  const grade = Number(item.salary_grade)
  const currentStep = Number(form.step || 1)
  const departmentId = form.deployed_department_id || item.plantilla_department_id
  const sameDepartment = String(departmentId) === String(item.plantilla_department_id)
  const divisionId = form.deployed_division_id || (sameDepartment ? item.plantilla_division_id : '') || ''
  const sameOffice = sameDepartment && String(divisionId) === String(item.plantilla_division_id || '')
  return {
    ...form,
    plantilla_id: item.id,
    position: item.position_title,
    grade,
    step: Number.isInteger(currentStep) && currentStep >= 1 && currentStep <= (grade === 33 ? 2 : 8) ? currentStep : 1,
    deployed_department_id: departmentId,
    deployed_division_id: divisionId,
    deployed_sub_unit_id: form.deployed_sub_unit_id || (sameOffice ? item.plantilla_sub_unit_id : '') || '',
  }
}
