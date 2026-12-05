const mongoose = require('mongoose');

const attendanceRecordSchema = new mongoose.Schema(
    {
        employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
        date: { type: String, required: true, index: true },
        shiftId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shift', default: null },
        checkInTime: { type: String, default: '' },
        checkOutTime: { type: String, default: '' },
        workingHours: { type: Number, default: 0, min: 0 },
        overtimeHours: { type: Number, default: 0, min: 0 },
        lateMinutes: { type: Number, default: 0, min: 0 },
        earlyDepartureMinutes: { type: Number, default: 0, min: 0 },
        status: {
            type: String,
            enum: ['Present', 'Late', 'HalfDay', 'Absent', 'OnLeave', 'Holiday'],
            default: 'Present'
        },
        source: { type: String, enum: ['Manual', 'SelfService', 'CSVImport', 'BiometricHook'], default: 'Manual' },
        correctionRequested: { type: Boolean, default: false },
        correctionNote: { type: String, default: '' },
        approvalStatus: { type: String, enum: ['Auto', 'Pending', 'Approved', 'Rejected'], default: 'Auto' },
        approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
    },
    { timestamps: true }
);

attendanceRecordSchema.index({ employeeId: 1, date: 1 }, { unique: true });

module.exports = mongoose.models.AttendanceRecord || mongoose.model('AttendanceRecord', attendanceRecordSchema);
