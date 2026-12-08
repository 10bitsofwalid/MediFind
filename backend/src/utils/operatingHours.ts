// backend/src/utils/operatingHours.ts
export interface IOperatingHours {
  openTime?: string;
  closeTime?: string;
  closed?: boolean;
  isOpen?: boolean;
  is24Hours?: boolean;
}

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const DAY_ABBREV_MAP: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

export interface OperatingHoursSummary {
  isOpen: boolean;
  hoursText: string;
}

function parseMinutes(hhmm?: string): number | null {
  if (!hhmm || typeof hhmm !== 'string') return null;
  const match = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return h * 60 + m;
}

function isWithinTimeWindow(curMin: number, openMin: number, closeMin: number): boolean {
  if (closeMin === openMin) return true;
  if (closeMin > openMin) {
    return curMin >= openMin && curMin <= closeMin;
  }
  // Overnight window (e.g. 20:00 - 02:00)
  return curMin >= openMin || curMin <= closeMin;
}

function expandDayToken(token: string): number[] {
  const clean = token.trim().toLowerCase();
  if (!clean) return [];
  if (clean.includes('-')) {
    const [startRaw, endRaw] = clean.split('-').map((s) => s.trim());
    const startIdx = DAY_ABBREV_MAP[startRaw];
    const endIdx = DAY_ABBREV_MAP[endRaw];
    if (startIdx === undefined || endIdx === undefined) return [];
    const days: number[] = [];
    let cursor = startIdx;
    for (let guard = 0; guard < 7; guard += 1) {
      days.push(cursor);
      if (cursor === endIdx) break;
      cursor = (cursor + 1) % 7;
    }
    return days;
  }
  const single = DAY_ABBREV_MAP[clean];
  return single !== undefined ? [single] : [];
}

function evaluateStringSchedule(scheduleText: string, currentDate: Date): OperatingHoursSummary {
  const trimmed = scheduleText.trim();
  if (!trimmed) {
    return { isOpen: true, hoursText: 'Open 24/7' };
  }

  if (/24\s*\/\s*7|open\s*24\s*hours?/i.test(trimmed) && !trimmed.includes(';')) {
    return { isOpen: true, hoursText: trimmed };
  }

  const todayIdx = currentDate.getDay();
  const curMin = currentDate.getHours() * 60 + currentDate.getMinutes();
  const segments = trimmed.split(';').map((s) => s.trim()).filter(Boolean);

  for (const segment of segments) {
    const colonIdx = segment.indexOf(':');
    if (colonIdx === -1) continue;
    const dayPart = segment.slice(0, colonIdx).trim();
    const hoursPart = segment.slice(colonIdx + 1).trim();
    const matchedDays = dayPart
      .split(',')
      .flatMap((part) => expandDayToken(part));

    if (!matchedDays.includes(todayIdx)) continue;

    if (/closed/i.test(hoursPart)) {
      return { isOpen: false, hoursText: 'Closed today' };
    }
    if (/24\s*hours?|24\s*\/\s*7/i.test(hoursPart)) {
      return { isOpen: true, hoursText: 'Open 24 Hours' };
    }
    const rangeMatch = hoursPart.match(/(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})/);
    if (rangeMatch) {
      const openMin = parseMinutes(rangeMatch[1]);
      const closeMin = parseMinutes(rangeMatch[2]);
      if (openMin !== null && closeMin !== null) {
        return {
          isOpen: isWithinTimeWindow(curMin, openMin, closeMin),
          hoursText: `${rangeMatch[1]} - ${rangeMatch[2]}`,
        };
      }
    }
  }

  // Fallback for single range string without day prefix e.g. "08:00 - 22:00"
  const plainRange = trimmed.match(/^(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})$/);
  if (plainRange) {
    const openMin = parseMinutes(plainRange[1]);
    const closeMin = parseMinutes(plainRange[2]);
    if (openMin !== null && closeMin !== null) {
      return {
        isOpen: isWithinTimeWindow(curMin, openMin, closeMin),
        hoursText: `${plainRange[1]} - ${plainRange[2]}`,
      };
    }
  }

  return { isOpen: true, hoursText: trimmed };
}

export function getPharmacyOpenState(
  operatingHours?: Record<string, IOperatingHours> | Map<string, IOperatingHours> | string | any,
  currentDate = new Date(),
  fallbackText?: string
): OperatingHoursSummary {
  if (!operatingHours) {
    if (fallbackText && fallbackText.trim()) {
      return evaluateStringSchedule(fallbackText, currentDate);
    }
    return { isOpen: true, hoursText: 'Open 24/7' };
  }

  if (typeof operatingHours === 'string') {
    return evaluateStringSchedule(operatingHours, currentDate);
  }

  const hoursMap =
    operatingHours instanceof Map ? operatingHours : new Map(Object.entries(operatingHours));

  if (hoursMap.size === 0) {
    if (fallbackText && fallbackText.trim()) {
      return evaluateStringSchedule(fallbackText, currentDate);
    }
    return { isOpen: false, hoursText: 'Closed today' };
  }

  const dayName = DAYS[currentDate.getDay()];
  const today = hoursMap.get(dayName) as IOperatingHours | undefined;
  if (!today) {
    return { isOpen: false, hoursText: 'Closed today' };
  }

  // Support both WeeklyHours (`isOpen: boolean`) and legacy (`closed: boolean`)
  const explicitlyClosed =
    today.closed === true || (typeof today.isOpen === 'boolean' && today.isOpen === false);
  if (explicitlyClosed) {
    return { isOpen: false, hoursText: 'Closed today' };
  }

  if (today.is24Hours) {
    return { isOpen: true, hoursText: 'Open 24 Hours' };
  }

  const openStr = today.openTime || '08:00';
  const closeStr = today.closeTime || '22:00';
  const openMin = parseMinutes(openStr) ?? 8 * 60;
  const closeMin = parseMinutes(closeStr) ?? 22 * 60;
  const curMin = currentDate.getHours() * 60 + currentDate.getMinutes();
  const isOpen = isWithinTimeWindow(curMin, openMin, closeMin);

  return { isOpen, hoursText: `${openStr} - ${closeStr}` };
}
