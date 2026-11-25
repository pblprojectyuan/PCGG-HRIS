import { describe, expect, it } from 'vitest'
import { applyPlantillaSelection } from './plantilla-assignment'

const item = {
  id: 10, position_title: 'BOARD SECRETARY V *', salary_grade: 24,
  plantilla_department_id: 2, plantilla_division_id: 3, plantilla_sub_unit_id: 4,
}

describe('plantilla selection', () => {
  it('fills the complete office hierarchy and inherits title and grade without changing access role', () => {
    expect(applyPlantillaSelection({ deployed_department_id: '2', step: 3, role: 'Regular Employee' }, item))
      .toMatchObject({
        plantilla_id: 10, position: item.position_title, grade: 24, step: 3,
        deployed_department_id: '2', deployed_division_id: 3, deployed_sub_unit_id: 4,
        role: 'Regular Employee',
      })
  })
  it('preserves a separately selected deployment rather than mixing in the official sub-unit', () => {
    expect(applyPlantillaSelection({ deployed_department_id: '9', deployed_division_id: '8', step: 1 }, item))
      .toMatchObject({ deployed_department_id: '9', deployed_division_id: '8', deployed_sub_unit_id: '' })
  })
  it('resets a step that is invalid for SG 33', () => {
    expect(applyPlantillaSelection({ step: 8 }, { ...item, salary_grade: '33' }).step).toBe(1)
    expect(applyPlantillaSelection({ step: 2 }, { ...item, salary_grade: '33' }).step).toBe(2)
  })
})
