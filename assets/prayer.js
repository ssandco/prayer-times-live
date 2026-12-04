/* Prayer Times — per-country calculation methods (ISNA default).
   Standard NOAA solar-position method. No API, no key, works offline.
   Times are computed in each city's own timezone, so a visitor in India
   still sees New York times in New York local time.
   computeDay(lat, lon, tz, y, m, d, method) accepts a method key
   ("makkah", "karachi", ...) or a method object {fajr, isha} /
   {fajr, ishaMin} / {fajr, isha, maghribAngle}. With no method passed it
   defaults to ISNA (Fajr 15 deg, Isha 15 deg), so old pages that call
   computeDay with 6 arguments keep the exact same times. */
(function () {
  'use strict';
  var KAABA = { lat: 21.4225, lon: 39.8262 };
  // Fajr/Isha angles per method (degrees below horizon). Makkah Isha is
  // 90 minutes after Maghrib, not an angle. Tehran Maghrib is the sun
  // 4.5 deg below the horizon, not sunset.
  var METHODS = {
    isna:    { fajr: 15,   isha: 15 },
    mwl:     { fajr: 18,   isha: 17 },
    egypt:   { fajr: 19.5, isha: 17.5 },
    makkah:  { fajr: 18.5, ishaMin: 90 },
    karachi: { fajr: 18,   isha: 18 },
    tehran:  { fajr: 17.7, isha: 14, maghribAngle: 4.5 },
    diyanet: { fajr: 18,   isha: 17 },
    jakim:   { fajr: 20,   isha: 18 }
  };
  function resolveMethod(method) {
    if (typeof method === 'string') return METHODS[method.toLowerCase()] || METHODS.isna;
    if (method && typeof method === 'object' && typeof method.fajr === 'number') return method;
    return METHODS.isna;
  }
  function d2r(d) { return d * Math.PI / 180; }
  function r2d(r) { return r * 180 / Math.PI; }

  function tzOffsetMinutes(tz, utcDate) {
    var dtf = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
    var p = {};
    dtf.formatToParts(utcDate).forEach(function (x) { p[x.type] = x.value; });
    var asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
    return (asUTC - utcDate.getTime()) / 60000;
  }
  function cityDateParts(tz, now) {
    var dtf = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
    var p = {};
    dtf.formatToParts(now || new Date()).forEach(function (x) { p[x.type] = x.value; });
    return { year: +p.year, month: +p.month, day: +p.day };
  }
  function dayOfYear(y, m, d) {
    return Math.floor((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 86400000);
  }
  function hourAngle(lat, decl, angleDeg) {
    var cosH = (Math.sin(d2r(angleDeg)) - Math.sin(d2r(lat)) * Math.sin(decl)) / (Math.cos(d2r(lat)) * Math.cos(decl));
    cosH = Math.max(-1, Math.min(1, cosH));
    return r2d(Math.acos(cosH)); // degrees
  }
  // Solar declination + equation of time for one date (used by the fallback below).
  function declEq(y, m, d) {
    var N = dayOfYear(y, m, d);
    var gamma = 2 * Math.PI / 365 * (N - 1);
    var eqtime = 229.18 * (0.000075 + 0.001868 * Math.cos(gamma) - 0.032077 * Math.sin(gamma) - 0.014615 * Math.cos(2 * gamma) - 0.040849 * Math.sin(2 * gamma));
    var decl = 0.006918 - 0.399912 * Math.cos(gamma) + 0.070257 * Math.sin(gamma) - 0.006758 * Math.cos(2 * gamma) + 0.000907 * Math.sin(2 * gamma) - 0.002697 * Math.cos(3 * gamma) + 0.00148 * Math.sin(3 * gamma);
    return { decl: decl, eqtime: eqtime };
  }
  // Hour angle, or null when the sun never reaches that angle that day
  // (midnight sun / polar night, far-north Alaska). Returns null instead of clamping.
  function hourAngleRaw(lat, decl, angleDeg) {
    var cosH = (Math.sin(d2r(angleDeg)) - Math.sin(d2r(lat)) * Math.sin(decl)) / (Math.cos(d2r(lat)) * Math.cos(decl));
    if (cosH < -1 || cosH > 1) return null;
    return r2d(Math.acos(cosH));
  }
  // High-latitude fallback ("nearest valid day", Aqrab-style): when the sun
  // never reaches an angle today (midnight sun / polar night, far-north
  // Alaska), use the hour angles of the nearest earlier day when ALL angles
  // were valid. One single fallback day keeps the times in order
  // (Fajr < Sunrise < Dhuhr < Asr < Maghrib < Isha). Only triggers above
  // ~60 deg latitude; normal cities never reach this code, so their times
  // are unchanged. The fallback uses the method's own Fajr angle (and
  // Tehran's Maghrib angle), so fallback days stay in order for every method.
  function asrAlt(lat, dc, factor) {
    return r2d(Math.atan(1 / (factor + Math.tan(Math.abs(d2r(lat) - dc)))));
  }
  function allAngles(lat, dc, M) {
    var sun = hourAngleRaw(lat, dc, -0.833);
    var fj = hourAngleRaw(lat, dc, -M.fajr);
    var ish = (M.isha != null) ? hourAngleRaw(lat, dc, -M.isha) : sun;
    var mg = (M.maghribAngle != null) ? hourAngleRaw(lat, dc, -M.maghribAngle) : sun;
    var a1 = hourAngleRaw(lat, dc, asrAlt(lat, dc, 1));
    var a2 = hourAngleRaw(lat, dc, asrAlt(lat, dc, 2));
    if (sun === null || fj === null || ish === null || mg === null || a1 === null || a2 === null) return null;
    return { sun: sun, fajr: fj, isha: ish, maghrib: mg, asr1: a1, asr2: a2 };
  }
  function anglesSafe(lat, decl, y, m, d, M) {
    var A = allAngles(lat, decl, M);
    if (A) return A;
    var dt = new Date(Date.UTC(y, m - 1, d));
    for (var i = 1; i <= 180; i++) {
      dt.setUTCDate(dt.getUTCDate() - 1);
      var p = declEq(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
      A = allAngles(lat, p.decl, M);
      if (A) return A;
    }
    return { sun: 90, fajr: 90, isha: 90, maghrib: 90, asr1: 90, asr2: 90 }; // should never happen
  }
  // Returns minutes from local midnight for each prayer, for one date.
  // method: a METHODS key string (e.g. "makkah") or a method object;
  // omitted/null/unknown defaults to ISNA.
  function computeDay(lat, lon, tz, y, m, d, method) {
    var M = resolveMethod(method);
    var N = dayOfYear(y, m, d);
    var gamma = 2 * Math.PI / 365 * (N - 1); // noon approx; fine to <1 min
    var eqtime = 229.18 * (0.000075 + 0.001868 * Math.cos(gamma) - 0.032077 * Math.sin(gamma) - 0.014615 * Math.cos(2 * gamma) - 0.040849 * Math.sin(2 * gamma));
    var decl = 0.006918 - 0.399912 * Math.cos(gamma) + 0.070257 * Math.sin(gamma) - 0.006758 * Math.cos(2 * gamma) + 0.000907 * Math.sin(2 * gamma) - 0.002697 * Math.cos(3 * gamma) + 0.00148 * Math.sin(3 * gamma);
    var tzOff = tzOffsetMinutes(tz, new Date(Date.UTC(y, m - 1, d, 12, 0, 0)));
    var solarNoon = 720 - 4 * lon - eqtime + tzOff; // local minutes
    var dhuhr = solarNoon + 1; // 1 min after solar noon, common practice
    var A = anglesSafe(lat, decl, y, m, d, M);
    var sunrise = solarNoon - A.sun / 15 * 60;
    var sunset = solarNoon + A.sun / 15 * 60;
    var maghrib = solarNoon + A.maghrib / 15 * 60; // = sunset, except Tehran (sun 4.5 deg below horizon)
    var fajr = solarNoon - A.fajr / 15 * 60;
    var isha = (M.ishaMin != null) ? maghrib + M.ishaMin : solarNoon + A.isha / 15 * 60;
    var asrShafii = solarNoon + A.asr1 / 15 * 60;
    var asrHanafi = solarNoon + A.asr2 / 15 * 60;
    // Ordering guard: in deep polar night (a few far-north Alaska towns in
    // Dec/Jan) the sun barely clears the horizon, so the true Asr time can
    // land within a minute of Dhuhr or Maghrib. Nudge it into order so the
    // page never shows Asr before Dhuhr or after Maghrib. For every normal
    // city the gaps are tens of minutes, so this never changes a real time.
    fajr = Math.min(fajr, sunrise - 1);
    dhuhr = Math.max(dhuhr, sunrise + 1);
    asrShafii = Math.min(Math.max(asrShafii, dhuhr + 1), maghrib - 2);
    asrHanafi = Math.min(Math.max(asrHanafi, asrShafii + 1), maghrib - 1);
    maghrib = Math.max(maghrib, asrHanafi + 1);
    isha = Math.max(isha, maghrib + 1);
    return { fajr: fajr, sunrise: sunrise, dhuhr: dhuhr, asrShafii: asrShafii, asrHanafi: asrHanafi, maghrib: maghrib, isha: isha, tzOff: tzOff };
  }
  function qibla(lat, lon) {
    var dLon = d2r(KAABA.lon - lon);
    var y = Math.sin(dLon);
    var x = Math.cos(d2r(lat)) * Math.tan(d2r(KAABA.lat)) - Math.sin(d2r(lat)) * Math.cos(dLon);
    var brg = (r2d(Math.atan2(y, x)) + 360) % 360;
    return brg;
  }
  function fmt(mins) {
    mins = ((Math.round(mins) % 1440) + 1440) % 1440;
    var h = Math.floor(mins / 60), m = mins % 60;
    var ap = h >= 12 ? 'PM' : 'AM';
    var h12 = h % 12; if (h12 === 0) h12 = 12;
    return h12 + ':' + String(m).padStart(2, '0') + ' ' + ap;
  }
  function hijri(date) {
    try { return new Intl.DateTimeFormat('en-US-u-ca-islamic', { day: 'numeric', month: 'long', year: 'numeric' }).format(date); }
    catch (e) { return ''; }
  }
  window.PrayerTimes = { computeDay: computeDay, qibla: qibla, fmt: fmt, hijri: hijri, cityDateParts: cityDateParts, tzOffsetMinutes: tzOffsetMinutes, METHODS: METHODS };
})();
