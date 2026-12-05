/** Roles that may edit plans for an assigned department (legacy + new names). */
const ADMIN_ROLES = ['Admin', 'SystemAdmin', 'OrgAdmin'];
const DEPARTMENT_HEAD_ROLES = ['DepartmentHead', 'Manager', 'DeptHead', 'Supervisor'];
const HR_ROLES = ['HrOfficer'];
const VIEW_ONLY_ROLES = ['User', 'ReadOnly'];

function isAdminRole(role) {
    return ADMIN_ROLES.includes(role);
}

function isDepartmentHeadRole(role) {
    return DEPARTMENT_HEAD_ROLES.includes(role);
}

function isHrRole(role) {
    return HR_ROLES.includes(role);
}

function isViewOnlyRole(role) {
    return VIEW_ONLY_ROLES.includes(role);
}

function canEditPlansForDepartment(user, targetDepartmentName) {
    if (!user || user.status === 'Inactive' || user.status === 'Locked') return false;
    if (isViewOnlyRole(user.role) || user.role === 'Employee') return false;
    if (isAdminRole(user.role)) {
        if (user.department && targetDepartmentName) {
            return user.department === targetDepartmentName;
        }
        return true;
    }
    if (isDepartmentHeadRole(user.role)) {
        if (!user.department) return false;
        return targetDepartmentName ? user.department === targetDepartmentName : true;
    }
    return false;
}

function canViewAdminArea(user) {
    if (!user || user.status === 'Inactive' || user.status === 'Locked') return false;
    if (isAdminRole(user.role)) {
        if (user.department && user.department !== 'Admin') return false;
        return true;
    }
    if (isHrRole(user.role)) return true;
    if (isDepartmentHeadRole(user.role)) {
        return user.department === 'Admin';
    }
    return false;
}

function canAccessHrConfidential(user) {
    if (!user || user.status === 'Inactive' || user.status === 'Locked') return false;
    if (isAdminRole(user.role)) {
        return !user.department || user.department === 'Admin';
    }
    if (isHrRole(user.role)) return true;
    if (isDepartmentHeadRole(user.role)) return user.department === 'Admin';
    return false;
}

module.exports = {
    ADMIN_ROLES,
    DEPARTMENT_HEAD_ROLES,
    HR_ROLES,
    VIEW_ONLY_ROLES,
    isAdminRole,
    isDepartmentHeadRole,
    isHrRole,
    isViewOnlyRole,
    canEditPlansForDepartment,
    canViewAdminArea,
    canAccessHrConfidential
};
