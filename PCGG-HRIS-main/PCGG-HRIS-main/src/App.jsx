import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { DataProvider } from './context/DataContext'
import Layout from './components/Layout'
import Login from './pages/Login'
import PasswordReset from './pages/PasswordReset'
import VerifyEmail from './pages/VerifyEmail'
import AccountSecurity from './pages/AccountSecurity'
import Dashboard from './pages/Dashboard'
import EmployeeList from './pages/employees/EmployeeList'
import EmployeeDetail from './pages/employees/EmployeeDetail'
import AttendanceLog from './pages/attendance/AttendanceLog'
import DTRView from './pages/attendance/DTRView'
import BiometricImport from './pages/attendance/BiometricImport'
import PayrollList from './pages/payroll/PayrollList'
import PayrollGeneration from './pages/payroll/PayrollGeneration'
import Payslip from './pages/payroll/Payslip'
import PayrollAdjustment from './pages/payroll/PayrollAdjustment'
import Reports from './pages/reports/Reports'
import AuditTrail from './pages/AuditTrail'
import TrainingList from './pages/training/TrainingList'
import TaxDistributionManager from './pages/tax/TaxDistributionManager'
import DeductionTypeManager from './pages/deductions/DeductionTypeManager'
import EmployeeDeductions from './pages/deductions/EmployeeDeductions'
import EarningTypeManager from './pages/earnings/EarningTypeManager'
import EmployeeEarnings from './pages/earnings/EmployeeEarnings'
import CostCenterManager from './pages/settings/CostCenterManager'
import DepartmentManager from './pages/settings/DepartmentManager'
import SalaryGradeManager from './pages/settings/SalaryGradeManager'
import PositionsManager from './pages/settings/PositionsManager'
import OrgStructure from './pages/organization/OrgStructure'
import PlantillaList from './pages/organization/PlantillaList'
import EmploymentTypeManager from './pages/settings/EmploymentTypeManager'
import PromotionTracksManager from './pages/settings/PromotionTracksManager'
import MigrationStatus from './pages/settings/MigrationStatus'
import DocumentRepository from './pages/documents/DocumentRepository'
import HolidayManager from './pages/settings/HolidayManager'
import LicenseManager from './pages/licenses/LicenseManager'
import LicenseLookupManager from './pages/licenses/LicenseLookupManager'
import AdministrativeCases from './pages/cases/AdministrativeCases'
import SALNManager from './pages/saln/SALNManager'
import ShiftManager from './pages/shifts/ShiftManager'
import PassSlipManager from './pages/pass-slips/PassSlipManager'
import OvertimeManager from './pages/overtime/OvertimeManager'
import ShiftChangeRequest from './pages/shifts/ShiftChangeRequest'
import DTRCorrection from './pages/attendance/DTRCorrection'
import WfhTimeClock from './pages/attendance/WfhTimeClock'
import AnnouncementBoard from './pages/communications/AnnouncementBoard'


function ProtectedRoute({ children }) {
  const { user } = useAuth()
  if (!user) return <Navigate to="/login" replace />
  if (user.email_verified === false) return <Navigate to="/verify-email" replace />
  return children
}

function AuthOnlyRoute({ children }) {
  const { user } = useAuth()
  return user ? children : <Navigate to="/login" replace />
}

function HROnlyRoute({ children }) {
  const { user } = useAuth()
  if (!user) return <Navigate to="/login" replace />
  const isHR = user.role === 'Super Administrator' || user.role === 'HR Administrator'
  return isHR ? children : <Navigate to="/dashboard" replace />
}

function AppRoutes() {
  const { user } = useAuth()
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/dashboard" replace /> : <Login />} />
      <Route path="/password-reset" element={user ? <Navigate to="/dashboard" replace /> : <PasswordReset />} />
      <Route path="/verify-email" element={<AuthOnlyRoute><VerifyEmail /></AuthOnlyRoute>} />
      <Route path="/" element={<ProtectedRoute><Layout /></ProtectedRoute>}>
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="dashboard" element={<Dashboard />} />
        <Route path="employees" element={<EmployeeList />} />
        <Route path="employees/:id" element={<EmployeeDetail />} />
        <Route path="my-profile" element={<EmployeeDetail />} />
        <Route path="account/security" element={<AccountSecurity />} />
        <Route path="attendance" element={<AttendanceLog />} />
        <Route path="attendance/wfh-clock" element={<WfhTimeClock />} />
        <Route path="attendance/simulator" element={<BiometricImport />} />
        <Route path="attendance/dtr/:empId/:month" element={<DTRView />} />
        <Route path="payroll" element={<PayrollList />} />
        <Route path="payroll/generate" element={<PayrollGeneration />} />
        <Route path="payroll/payslip/:payrollId" element={<Payslip />} />
        <Route path="payroll/adjust/:payrollId" element={<PayrollAdjustment />} />
        <Route path="reports" element={<Reports />} />
        <Route path="audit" element={<AuditTrail />} />
        <Route path="migration" element={<MigrationStatus />} />
        <Route path="training" element={<TrainingList />} />
        <Route path="tax-distributions" element={<TaxDistributionManager />} />
        <Route path="deduction-types" element={<DeductionTypeManager />} />
        <Route path="employee-deductions" element={<EmployeeDeductions />} />
        <Route path="earning-types" element={<EarningTypeManager />} />
        <Route path="employee-earnings" element={<EmployeeEarnings />} />
        <Route path="cost-centers" element={<CostCenterManager />} />
        <Route path="departments" element={<DepartmentManager />} />
        <Route path="salary-grades" element={<HROnlyRoute><SalaryGradeManager /></HROnlyRoute>} />
        <Route path="positions" element={<HROnlyRoute><PositionsManager /></HROnlyRoute>} />
        <Route path="org-structure" element={<HROnlyRoute><OrgStructure /></HROnlyRoute>} />
        <Route path="plantilla" element={<HROnlyRoute><PlantillaList /></HROnlyRoute>} />
        <Route path="employment-types" element={<HROnlyRoute><EmploymentTypeManager /></HROnlyRoute>} />
        <Route path="promotion-tracks" element={<HROnlyRoute><PromotionTracksManager /></HROnlyRoute>} />
        <Route path="documents" element={<HROnlyRoute><DocumentRepository /></HROnlyRoute>} />
        <Route path="holidays" element={<HROnlyRoute><HolidayManager /></HROnlyRoute>} />
        <Route path="licenses" element={<HROnlyRoute><LicenseManager /></HROnlyRoute>} />
        <Route path="licenses/reference-data" element={<HROnlyRoute><LicenseLookupManager /></HROnlyRoute>} />
        <Route path="administrative-cases" element={<HROnlyRoute><AdministrativeCases /></HROnlyRoute>} />
        <Route path="saln" element={<ProtectedRoute><SALNManager /></ProtectedRoute>} />
        <Route path="shifts" element={<HROnlyRoute><ShiftManager /></HROnlyRoute>} />
        <Route path="pass-slips" element={<ProtectedRoute><PassSlipManager /></ProtectedRoute>} />
        <Route path="overtime" element={<ProtectedRoute><OvertimeManager /></ProtectedRoute>} />
        <Route path="shift-changes" element={<ProtectedRoute><ShiftChangeRequest /></ProtectedRoute>} />
        <Route path="dtr-corrections" element={<ProtectedRoute><DTRCorrection /></ProtectedRoute>} />
        <Route path="announcements" element={<ProtectedRoute><AnnouncementBoard /></ProtectedRoute>} />
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <DataProvider>
          <AppRoutes />
        </DataProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}
