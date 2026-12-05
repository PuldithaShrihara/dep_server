/**
 * Validated Sri Lankan NIC Parser (Phase 2.3).
 * Supports:
 * - Old 10-character NIC: YYDDDXXXX[V|X] (e.g., 951234567V)
 * - New 12-character NIC: YYYYDDDXXXXX (e.g., 199512345678)
 *
 * Returns { valid, format, dateOfBirth (YYYY-MM-DD), gender ('Male'|'Female'), error? }.
 * Note: Callers must NEVER silently overwrite a manually verified employee DOB.
 */
const MONTH_DAYS_LEAP = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function parseSriLankanNIC(rawNic) {
    const cleaned = String(rawNic || '').trim().toUpperCase();
    if (!cleaned) return { valid: false, error: 'NIC is empty' };

    let year;
    let dayOfYear;
    let format;

    if (/^\d{9}[VX]$/.test(cleaned)) {
        format = 'old';
        year = 1900 + parseInt(cleaned.slice(0, 2), 10);
        dayOfYear = parseInt(cleaned.slice(2, 5), 10);
    } else if (/^\d{12}$/.test(cleaned)) {
        format = 'new';
        year = parseInt(cleaned.slice(0, 4), 10);
        dayOfYear = parseInt(cleaned.slice(4, 7), 10);
    } else {
        return { valid: false, error: 'NIC must be 9 digits + V/X or 12 digits' };
    }

    if (year < 1900 || year > new Date().getFullYear()) {
        return { valid: false, error: 'NIC birth year is out of valid range' };
    }

    let gender = 'Male';
    let days = dayOfYear;
    if (days > 500) {
        gender = 'Female';
        days -= 500;
    }

    if (days < 1 || days > 366) {
        return { valid: false, error: 'NIC day-of-year value is invalid' };
    }

    // Sri Lankan NIC encoding always uses leap-year day numbering (Feb = 29 days)
    let month = 0;
    let remaining = days;
    for (let i = 0; i < MONTH_DAYS_LEAP.length; i++) {
        if (remaining <= MONTH_DAYS_LEAP[i]) {
            month = i + 1;
            break;
        }
        remaining -= MONTH_DAYS_LEAP[i];
    }

    const isLeapYear = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    let day = remaining;
    if (month === 2 && day === 29 && !isLeapYear) {
        day = 28;
    }

    const pad = (n) => String(n).padStart(2, '0');
    const dateOfBirth = `${year}-${pad(month)}-${pad(day)}`;

    return {
        valid: true,
        normalized: cleaned,
        format,
        year,
        dateOfBirth,
        dob: dateOfBirth,
        gender
    };
}

module.exports = { parseSriLankanNIC, parseSriLankanNic: parseSriLankanNIC };
