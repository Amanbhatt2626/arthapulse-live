'use strict';

const { NSE_HOLIDAYS, US_HOLIDAYS, US_EARLY_CLOSE } = require('./config');

function getTzParts(date, timeZone) {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
  const parts = {};
  for (const p of fmt.formatToParts(date)) {
    if (p.type !== 'literal') parts[p.type] = p.value;
  }
  const hour = Number(parts.hour === '24' ? '0' : parts.hour);
  const minute = Number(parts.minute);
  const second = Number(parts.second);
  return {
    dateStr: `${parts.year}-${parts.month}-${parts.day}`,
    weekday: parts.weekday,
    hour,
    minute,
    second,
    mins: hour * 60 + minute,
    timeLabel: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}`
  };
}

function computeExchangeStatus(region, now = new Date()) {
  const isIN = region === 'IN';
  const tz = isIN ? 'Asia/Kolkata' : 'America/New_York';
  const holidays = isIN ? NSE_HOLIDAYS : US_HOLIDAYS;
  const p = getTzParts(now, tz);
  const isWeekend = p.weekday === 'Sat' || p.weekday === 'Sun';
  const isHoliday = holidays.has(p.dateStr);
  const preStart = isIN ? 9 * 60 : 4 * 60;
  const openMin = isIN ? 9 * 60 + 15 : 9 * 60 + 30;
  const closeMin = isIN ? 15 * 60 + 30 : (US_EARLY_CLOSE.has(p.dateStr) ? 13 * 60 : 16 * 60);

  let status = 'CLOSED';
  let reason = isHoliday ? 'Holiday' : (isWeekend ? 'Weekend' : 'After hours');

  if (!isWeekend && !isHoliday) {
    if (p.mins >= openMin && p.mins < closeMin) {
      status = 'OPEN';
      reason = 'Regular session';
    } else if (p.mins >= preStart && p.mins < openMin) {
      status = 'PRE';
      reason = isIN ? 'Pre-open' : 'Pre-market';
    }
  }

  let minsRemaining = 0;
  if (status === 'OPEN') {
    minsRemaining = Math.max(0, closeMin - p.mins);
  } else {
    let probe = new Date(now.getTime());
    for (let addDays = 0; addDays <= 10; addDays++) {
      const tp = getTzParts(probe, tz);
      const wknd = tp.weekday === 'Sat' || tp.weekday === 'Sun';
      if (!wknd && !holidays.has(tp.dateStr)) {
        if (addDays === 0 && tp.mins < openMin) {
          minsRemaining = openMin - tp.mins;
          break;
        } else if (addDays > 0) {
          minsRemaining = addDays * 1440 + (openMin - p.mins);
          break;
        }
      }
      probe = new Date(probe.getTime() + 86400000);
    }
  }

  const d = Math.floor(minsRemaining / 1440);
  const h = Math.floor((minsRemaining % 1440) / 60);
  const m = minsRemaining % 60;
  const countdown = status === 'OPEN'
    ? `Closes in ${h}h ${String(m).padStart(2, '0')}m`
    : `Opens in ${d > 0 ? d + 'd ' : ''}${h}h ${String(m).padStart(2, '0')}m`;

  return {
    region,
    status,
    reason,
    isOpen: status === 'OPEN',
    countdown,
    tzTime: p.timeLabel,
    dateStr: p.dateStr
  };
}

function getAllMarketStatuses(now = new Date()) {
  const nse = computeExchangeStatus('IN', now);
  const us = computeExchangeStatus('GLOBAL', now);
  const etHour = getTzParts(now, 'America/New_York').hour;
  const istHour = getTzParts(now, 'Asia/Kolkata').hour;
  const diffH = (istHour - etHour + 24) % 24;
  return {
    serverTimeUtc: now.toISOString(),
    IN: nse,
    GLOBAL: us,
    usHoursInIst: diffH >= 10 ? '8:00 PM–2:30 AM IST' : '7:00 PM–1:30 AM IST'
  };
}

module.exports = { computeExchangeStatus, getAllMarketStatuses, getTzParts };
