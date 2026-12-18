import { lazy } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { ProfilePhotoProvider } from './context/ProfilePhotoContext'
import { PdsComplianceProvider } from './context/PdsComplianceContext'
import { DataProvider } from './context/DataContext'
import Layout from './components/Layout'
import Login from './pages/Login'
import PasswordReset from './pages/PasswordReset'
import VerifyEmail from './pages/VerifyEmail'
import PasswordChangeForm from './components/PasswordChangeForm'
import { SessionTransitionProvider } from './motion/SessionTransition'

// Route-level code splitting: each page is its own chunk, fetched on first
// navigation (Layout wraps <Outlet/> in <Suspense>). Login and the shell stay
// in the entry chunk so the sign-in screen never waits on page code.
const AccountSecurity = lazy(() => import('./pages/AccountSecurity'))
const Settings = lazy(() => import('./pages/settings/Settings'))
const Appearance = lazy(() => import('./pages/settings/Appearance'))
const NotificationsPage = lazy(() => import('./pages/notifications/NotificationsPage'))
const Dashboard = lazy(() => import('./pages/Dashboard'))
const DashboardAnalytics = lazy(() => import('./pages/Dashboard').then(module => ({ default: module.DashboardAnalytics })))
const EmployeeList = lazy(() => import('./pages/employees/EmployeeList'))
const EmployeeDetail = lazy(() => import('./pages/employees/EmployeeDetail'))
const EmploymentActions = lazy(() => import('./pages/EmploymentActions'))
const AttendanceLog = lazy(() => import('./pages/attendance/AttendanceLog'))
const DTRView = lazy(() => import('./pages/attendance/DTRView'))
const BiometricImport = lazy(() => import('./pages/attendance/BiometricImport'))
const PayrollList = lazy(() => import('./pages/payroll/PayrollList'))
const MyPayslips = lazy(() => import('./pages/payroll/MyPayslips'))
const PayrollGeneration = lazy(() => import('./pages/payroll/PayrollGeneration'))
const PayrollRegister = lazy(() => import('./pages/payroll/PayrollRegister'))
const Payslip = lazy(() => import('./pages/payroll/Payslip'))
const PayrollAdjustment = lazy(() => import('./pages/payroll/PayrollAdjustment'))
const Reports = lazy(() => import('./pages/reports/Reports'))
const AuditTrail = lazy(() => import('./pages/AuditTrail'))
const TrainingList = lazy(() => import('./pages/training/TrainingList'))
const TaxDistributionManager = lazy(() => import('./pages/tax/TaxDistributionManager'))
const DeductionTypeManager = lazy(() => import('./pages/deductions/DeductionTypeManager'))
const EmployeeDeductions = lazy(() => import('./pages/deductions/EmployeeDeductions'))
const EarningTypeManager = lazy(() => import('./pages/earnings/EarningTypeManager'))
const EmployeeEarnings = lazy(() => import('./pages/earnings/EmployeeEarnings'))
const DepartmentManager = lazy(() => import('./pages/settings/DepartmentManager'))
const SalaryGradeManager = lazy(() => import('./pages/settings/SalaryGradeManager'))
const OrgStructure = lazy(() => import('./pages/organization/OrgStructure'))
const PlantillaList = lazy(() => import('./pages/organization/PlantillaList'))
const EmploymentTypeManager = lazy(() => import('./pages/settings/EmploymentTypeManager'))
const AttendanceStatusManager = lazy(() => import('./pages/settings/AttendanceStatusManager'))
const DocumentRepository = lazy(() => import('./pages/documents/DocumentRepository'))
const HolidayManager = lazy(() => import('./pages/settings/HolidayManager'))
const LicenseManager = lazy(() => import('./pages/licenses/LicenseManager'))
const LicenseLookupManager = lazy(() => import('./pages/licenses/LicenseLookupManager'))
const AdministrativeCases = lazy(() => import('./pages/cases/AdministrativeCases'))
const InternalReports = lazy(() => import('./pages/cases/InternalReports'))
const ShiftManager = lazy(() => import('./pages/shifts/ShiftManager'))
const PassSlipManager = lazy(() => import('./pages/pass-slips/PassSlipManager'))
const LeaveApplications = lazy(() => import('./pages/leave/LeaveApplications'))
const OvertimeManager = lazy(() => import('./pages/overtime/OvertimeManager'))
const DTRCorrection = lazy(() => import('./pages/attendance/DTRCorrection'))
const TimeClock = lazy(() => import('./pages/attendance/TimeClock'))
const AnnouncementBoard = lazy(() => import('./pages/communications/AnnouncementBoard'))


function ProtectedRoute({ children }) {
  const { user } = useAuth()
  if (!user) return <Navigate to="/login" replace />
  if (user.email_verified === false) return <Navigate to="/verify-email" replace />
  if (user.must_change_password) return <Navigate to="/change-password" replace />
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
      <Route path="/verify-email" element={<VerifyEmail />} />
      <Route path="/change-password" element={<AuthOnlyRoute>
        {user?.email_verified === false ? <Navigate to="/verify-email" replace /> :
          <div className="card" style={{ maxWidth: 500, margin: '5vh auto', padding: 24 }}>
            <h2>Change your password</h2>
            <p>You must change your password before continuing. A verification code will be sent to your email.</p>
            <PasswordChangeForm />
          </div>}
      </AuthOnlyRoute>} />
      <Route path="/" element={<ProtectedRoute><Layout /></ProtectedRoute>}>
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="dashboard" element={<Dashboard />} />
        <Route path="dashboard/analytics" element={<DashboardAnalytics />} />
        <Route path="employees" element={<EmployeeList />} />
        <Route path="employees/:id" element={<EmployeeDetail />} />
        <Route path="employment-actions" element={<HROnlyRoute><EmploymentActions /></HROnlyRoute>} />
        <Route path="my-profile" element={<EmployeeDetail />} />
        <Route path="account/security" element={<AccountSecurity />} />
        <Route path="settings" element={<Settings />} />
        <Route path="settings/appearance" element={<Appearance />} />
        <Route path="attendance" element={<AttendanceLog />} />
        <Route path="attendance/statuses" element={<HROnlyRoute><AttendanceStatusManager /></HROnlyRoute>} />
        <Route path="attendance/time-clock" element={<TimeClock key="regular" />} />
        <Route path="attendance/wfh-clock" element={<TimeClock key="wfh" wfh />} />
        <Route path="attendance/simulator" element={<BiometricImport />} />
        <Route path="attendance/dtr/:empId/:month" element={<DTRView />} />
        <Route path="payroll" element={<PayrollList />} />
        <Route path="my-payslips" element={<MyPayslips />} />
        <Route path="my-payslips/:payrollId" element={<Payslip />} />
        <Route path="payroll/generate" element={<PayrollGeneration />} />
        <Route path="payroll/register" element={<PayrollRegister />} />
        <Route path="payroll/payslip/:payrollId" element={<Payslip />} />
        <Route path="payroll/adjust/:payrollId" element={<PayrollAdjustment />} />
        <Route path="reports" element={<Reports />} />
        <Route path="audit" element={<AuditTrail />} />
        <Route path="training" element={<TrainingList />} />
        <Route path="tax-distributions" element={<TaxDistributionManager />} />
        <Route path="deduction-types" element={<DeductionTypeManager />} />
        <Route path="employee-deductions" element={<EmployeeDeductions />} />
        <Route path="earning-types" element={<EarningTypeManager />} />
        <Route path="employee-earnings" element={<EmployeeEarnings />} />
        <Route path="departments" element={<DepartmentManager />} />
        <Route path="salary-grades" element={<HROnlyRoute><SalaryGradeManager /></HROnlyRoute>} />
        <Route path="org-structure" element={<HROnlyRoute><OrgStructure /></HROnlyRoute>} />
        <Route path="plantilla" element={<HROnlyRoute><PlantillaList /></HROnlyRoute>} />
        <Route path="employment-types" element={<HROnlyRoute><EmploymentTypeManager /></HROnlyRoute>} />
        <Route path="documents" element={<HROnlyRoute><DocumentRepository /></HROnlyRoute>} />
        <Route path="holidays" element={<HROnlyRoute><HolidayManager /></HROnlyRoute>} />
        <Route path="licenses" element={<HROnlyRoute><LicenseManager /></HROnlyRoute>} />
        <Route path="licenses/reference-data" element={<HROnlyRoute><LicenseLookupManager /></HROnlyRoute>} />
        <Route path="administrative-cases" element={<HROnlyRoute><AdministrativeCases /></HROnlyRoute>} />
        <Route path="internal-reports" element={<InternalReports />} />
        <Route path="saln/*" element={<Navigate to="/dashboard" replace />} />
        <Route path="shifts" element={<HROnlyRoute><ShiftManager /></HROnlyRoute>} />
        <Route path="pass-slips" element={<ProtectedRoute><PassSlipManager /></ProtectedRoute>} />
        <Route path="leave" element={<ProtectedRoute><LeaveApplications /></ProtectedRoute>} />
        <Route path="overtime" element={<ProtectedRoute><OvertimeManager /></ProtectedRoute>} />
        <Route path="shift-changes" element={<ProtectedRoute><div className="card"><div className="card-body"><h2>Shift Changes</h2><p>Shift change requests are temporarily retired.</p></div></div></ProtectedRoute>} />
        <Route path="dtr-corrections" element={<ProtectedRoute><DTRCorrection /></ProtectedRoute>} />
        <Route path="notifications" element={<ProtectedRoute><NotificationsPage /></ProtectedRoute>} />
        <Route path="announcements" element={<ProtectedRoute><AnnouncementBoard /></ProtectedRoute>} />
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <SessionTransitionProvider>
      <AuthProvider>
        <ProfilePhotoProvider>
        <PdsComplianceProvider>
        <DataProvider>
          <AppRoutes />
        </DataProvider>
        </PdsComplianceProvider>
        </ProfilePhotoProvider>
      </AuthProvider>
      </SessionTransitionProvider>
    </BrowserRouter>
  )
}
