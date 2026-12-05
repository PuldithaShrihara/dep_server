/** Roles that may edit plans for an assigned department (legacy + new names). */
const ADMIN_ROLES = ['Admin', 'SystemAdmin', 'OrgAdmin'];
const DEPARTMENT_HEAD_ROLES = ['DepartmentHead', 'Manager', 'DeptHead'];
const SUPERVISOR_ROLES = ['Supervisor'];
const HR_ROLES = ['HrOfficer'];
const VIEW_ONLY_ROLES = ['User', 'ReadOnly'];
const EMPLOYEE_ROLES = ['Employee'];

function isAdminRole(role) {
    return ADMIN_ROLES.includes(role);
}

function isSystemAdmin(user) {
    if (!user || user.status === 'Inactive' || user.status === 'Locked') return false;
    return isAdminRole(user.role) && !user.department;
}

function isDepartmentHeadRole(role) {
    return DEPARTMENT_HEAD_ROLES.includes(role);
}

function isSupervisorRole(role) {
    return SUPERVISOR_ROLES.includes(role);
}

function isHrRole(role) {
    return HR_ROLES.includes(role);
}

function isViewOnlyRole(role) {
    return VIEW_ONLY_ROLES.includes(role);
}

function isEmployeeRole(role) {
    return EMPLOYEE_ROLES.includes(role);
}

function canEditPlansForDepartment(user, targetDepartmentName = null) {
    if (!user || user.status === 'Inactive' || user.status === 'Locked') return false;
    if (isViewOnlyRole(user.role) || isEmployeeRole(user.role)) return false;
    if (isAdminRole(user.role)) {
        if (user.department && targetDepartmentName) {
            return user.department === targetDepartmentName;
        }
        return true;
    }
    if (isDepartmentHeadRole(user.role) || isSupervisorRole(user.role)) {
        // Security fix: unassigned non-admin users MUST NOT receive global editing privileges
        if (!user.department) return false;
        return targetDepartmentName ? user.department === targetDepartmentName : true;
    }
    return false;
}

function canAccessHrArea(user) {
    if (!user || user.status === 'Inactive' || user.status === 'Locked') return false;
    if (isViewOnlyRole(user.role) || isEmployeeRole(user.role)) return false;
    if (isAdminRole(user.role)) {
        return !user.department || user.department === 'Admin' || user.department === 'HR';
    }
    if (isHrRole(user.role)) return true;
    if (isDepartmentHeadRole(user.role)) {
        return user.department === 'Admin' || user.department === 'HR';
    }
    return false;
}

function canViewAdminArea(user) {
    return isSystemAdmin(user) || canAccessHrArea(user);
}

module.exports = {
    ADMIN_ROLES,
    DEPARTMENT_HEAD_ROLES,
    SUPERVISOR_ROLES,
    HR_ROLES,
    VIEW_ONLY_ROLES,
    EMPLOYEE_ROLES,
    isAdminRole,
    isSystemAdmin,
    isDepartmentHeadRole,
    isSupervisorRole,
    isHrRole,
    isViewOnlyRole,
    isEmployeeRole,
    canEditPlansForDepartment,
    canAccessHrArea,
    canAccessHrConfidential: canAccessHrArea,
    canViewAdminArea
};
