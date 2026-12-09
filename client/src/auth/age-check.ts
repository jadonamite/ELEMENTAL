/**
 * The age check, asked at the registrar's desk just before sign-in. Only the outcome is kept on this
 * device ('over' or 'under'), never the date; a failed check is remembered so a changed date does not pass.
 */

const STORAGE_AGE_KEY = 'elements_age_gate';
/** Set when the player agreed to the Terms and Privacy Policy at the age check. */
const STORAGE_AGREED_KEY = 'elements_consent_accepted';

export function calculateAge(dobString: string, referenceDate = new Date()): number {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dobString);
  const birth = parts ? new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])) : new Date(dobString);
  if (isNaN(birth.getTime())) return -1;
  let age = referenceDate.getFullYear() - birth.getFullYear();
  const m = referenceDate.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && referenceDate.getDate() < birth.getDate())) {
    age--;
  }
  return age;
}

export type BirthDate =
  | { ok: true; iso: string }
  | { ok: false; field: 'day' | 'month' | 'year'; message: string };

/** Day, month and year as typed into the age check; a real date that has already happened. */
export function parseBirthDate(day: string, month: string, year: string, today = new Date()): BirthDate {
  const d = Number(day), m = Number(month), y = Number(year);
  if (!day && !month && !year) return { ok: false, field: 'day', message: 'Enter your date of birth.' };
  if (!d || d < 1 || d > 31) return { ok: false, field: 'day', message: 'Enter the day of the month.' };
  if (!m || m < 1 || m > 12) return { ok: false, field: 'month', message: 'Choose a month.' };
  if (!/^\d{4}$/.test(year) || y < 1900 || y > today.getFullYear()) return { ok: false, field: 'year', message: 'Enter the year as four digits.' };
  const date = new Date(y, m - 1, d);
  if (date.getDate() !== d || date.getMonth() !== m - 1) return { ok: false, field: 'day', message: 'That day isn\'t in that month.' };
  if (date > today) return { ok: false, field: 'year', message: 'That date hasn\'t happened yet.' };
  const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return { ok: true, iso };
}

function storedAge(): string | null {
  try {
    return localStorage.getItem(STORAGE_AGE_KEY);
  } catch {
    return null;
  }
}

function remember(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage access may be restricted
  }
}

/**
 * Resolves true once this device has passed the age check and agreed to the Terms, asking for it in
 * `overlay` if it has not; false when the player is under the cutoff or closes the check.
 */
export function passAgeCheck(overlay: HTMLElement): Promise<boolean> {
  const state = storedAge();
  if (state === 'over') return Promise.resolve(true);
  return new Promise((resolve) => {
    if (state === 'under') renderBlocked(overlay, resolve);
    else renderForm(overlay, resolve);
  });
}

function renderForm(overlay: HTMLElement, resolve: (passed: boolean) => void): void {
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  overlay.innerHTML = `
    <div class="opening-modal age-gate" role="dialog" aria-modal="true" aria-labelledby="age-title">
      <p class="opening-kicker">Before you enter</p>
      <h2 id="age-title">When were you born?</h2>
      <p class="opening-subtitle">We only keep whether you can play, never the date.</p>
      <form id="age-form" class="opening-form" novalidate>
        <fieldset class="opening-date">
          <legend>Date of birth</legend>
          <div class="form-group">
            <label for="dob-day">Day</label>
            <input id="dob-day" name="day" inputmode="numeric" autocomplete="bday-day" maxlength="2" placeholder="DD" required />
          </div>
          <div class="form-group">
            <label for="dob-month">Month</label>
            <select id="dob-month" name="month" autocomplete="bday-month" required>
              <option value="" selected disabled>Month</option>
              ${months.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label for="dob-year">Year</label>
            <input id="dob-year" name="year" inputmode="numeric" autocomplete="bday-year" maxlength="4" placeholder="YYYY" required />
          </div>
        </fieldset>
        <label class="opening-agree">
          <input type="checkbox" id="age-agree" required />
          <span>I agree to the <a href="/legal/terms.html" target="_blank" rel="noopener">Terms</a> and <a href="/legal/privacy.html" target="_blank" rel="noopener">Privacy Policy</a>, and to ELEMENTS keeping what the game needs on this device.</span>
        </label>
        <p id="age-error" class="opening-error" role="alert"></p>
        <div class="login-actions">
          <button type="submit" class="opening-button primary">Continue</button>
          <button type="button" class="opening-button secondary" id="age-later">Return later</button>
        </div>
      </form>
      <nav class="opening-footer" aria-label="Legal">
        <a href="/legal/terms.html" target="_blank" rel="noopener">Terms</a>
        <a href="/legal/privacy.html" target="_blank" rel="noopener">Privacy</a>
        <a href="/legal/cookies.html" target="_blank" rel="noopener">Cookies</a>
      </nav>
    </div>
  `;

  const form = overlay.querySelector<HTMLFormElement>('#age-form')!;
  const day = overlay.querySelector<HTMLInputElement>('#dob-day')!;
  const month = overlay.querySelector<HTMLSelectElement>('#dob-month')!;
  const year = overlay.querySelector<HTMLInputElement>('#dob-year')!;
  const error = overlay.querySelector<HTMLParagraphElement>('#age-error')!;
  const agree = overlay.querySelector<HTMLInputElement>('#age-agree')!;
  overlay.querySelector<HTMLButtonElement>('#age-later')!.addEventListener('click', () => resolve(false), { once: true });
  agree.addEventListener('change', () => { if (agree.checked) { agree.setAttribute('aria-invalid', 'false'); error.textContent = ''; } });
  const digitsOnly = (input: HTMLInputElement): void => { input.value = input.value.replace(/\D/g, ''); };
  day.addEventListener('input', () => { digitsOnly(day); if (day.value.length === 2) month.focus(); });
  month.addEventListener('change', () => year.focus());
  year.addEventListener('input', () => digitsOnly(year));
  day.focus({ preventScroll: true });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const dob = parseBirthDate(day.value, month.value, year.value);
    const fields: Array<[HTMLInputElement | HTMLSelectElement, boolean]> = [
      [day, !dob.ok && dob.field === 'day'], [month, !dob.ok && dob.field === 'month'], [year, !dob.ok && dob.field === 'year'],
    ];
    for (const [field, bad] of fields) field.setAttribute('aria-invalid', String(bad));
    if (!dob.ok) {
      error.textContent = dob.message;
      fields.find(([, bad]) => bad)?.[0].focus();
      return;
    }
    if (calculateAge(dob.iso) < 13) {
      remember(STORAGE_AGE_KEY, 'under');
      renderBlocked(overlay, resolve);
    } else if (!agree.checked) {
      agree.setAttribute('aria-invalid', 'true');
      error.textContent = 'Tick the box to agree before you continue.';
      agree.focus();
    } else {
      remember(STORAGE_AGREED_KEY, 'true');
      remember(STORAGE_AGE_KEY, 'over');
      overlay.innerHTML = '';
      resolve(true);
    }
  });
}

function renderBlocked(overlay: HTMLElement, resolve: (passed: boolean) => void): void {
  overlay.innerHTML = `
    <div class="opening-modal age-blocked" role="dialog" aria-modal="true" aria-labelledby="age-blocked-title">
      <p class="opening-kicker">ELEMENTS</p>
      <h2 id="age-blocked-title">Not yet</h2>
      <p class="opening-subtitle">Signing in to ELEMENTS isn't available to you on this device.</p>
      <div class="login-actions">
        <button type="button" class="opening-button secondary" id="age-blocked-close">Close</button>
      </div>
      <nav class="opening-footer" aria-label="Legal">
        <a href="/legal/terms.html" target="_blank" rel="noopener">Terms</a>
        <a href="/legal/privacy.html" target="_blank" rel="noopener">Privacy</a>
      </nav>
    </div>
  `;
  const close = overlay.querySelector<HTMLButtonElement>('#age-blocked-close')!;
  close.addEventListener('click', () => resolve(false), { once: true });
  close.focus({ preventScroll: true });
}
