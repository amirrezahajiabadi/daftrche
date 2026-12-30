/* ═══ Study page markup (detail sheet and course form) ═══
   Kept out of index.html so a first load that never opens the study page does
   not carry it. js/app.js injects it into #studyHost once, before js/study.js
   starts, and it sits in the same place the markup had: before the shared due
   overlay, so the Jalali date picker still stacks above the course form. */
export const STUDY_HTML = `<!-- ═══ Study Modals (placed before #dueOverlay so Jalali date picker stacks above) ═══ -->
<div class="overlay" id="studyCourseDetailOverlay" hidden>
  <div class="scd-card" id="studyCourseDetailCard" role="dialog" aria-modal="true" aria-labelledby="scdTitle">
    <div class="scd-head">
      <div>
        <h2 id="scdTitle"></h2>
        <p class="scd-meta" id="scdMeta"></p>
      </div>
      <div class="scd-head-acts">
        <button type="button" class="scd-focus-btn" id="scdFocusBtn" title="شروع تمرکز روی کار این درس">شروع تمرکز</button>
        <button type="button" class="r-icon" id="scdEditCourseBtn" aria-label="ویرایش درس"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/></svg></button>
        <button type="button" class="r-icon" id="scdCloseBtn" aria-label="بستن" data-autofocus><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      </div>
    </div>
    <div class="scd-sec">
      <h3 class="scd-sec-title">برنامهٔ کلاسی</h3>
      <div class="scd-sessions" id="scdSessions"></div>
    </div>
    <div class="scd-sec">
      <h3 class="scd-sec-title">کارها و تکالیف مرتبط</h3>
      <ul class="scd-list" id="scdTasksList"></ul>
      <form class="scd-quick-form" id="scdQuickTaskForm" autocomplete="off">
        <input type="text" id="scdQuickTaskInput" maxlength="120" placeholder="+ افزودن کار جدید برای این درس…">
        <button type="submit">افزودن</button>
      </form>
    </div>
    <div class="scd-sec">
      <h3 class="scd-sec-title">جزوه‌ها و کتاب‌های PDF</h3>
      <ul class="scd-list" id="scdBooksList"></ul>
      <div id="scdBookLinkRow" hidden>
        <select id="scdBookLinkSelect" class="te-select" aria-label="اتصال کتاب به این درس"></select>
      </div>
    </div>
  </div>
</div>

<div class="overlay" id="studyCourseFormOverlay" hidden>
  <form class="scf-card" id="studyCourseForm" role="dialog" aria-modal="true" aria-labelledby="scfHeading" novalidate>
    <div class="scf-head">
      <h2 id="scfHeading">افزودن درس جدید</h2>
      <button type="button" class="r-icon" id="scfCloseBtn" aria-label="بستن"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
    </div>
    <label class="te-label" for="scfName">نام درس</label>
    <input type="text" id="scfName" class="te-input" data-autofocus maxlength="80" autocomplete="off" placeholder="مثلاً ساختمان داده‌ها">
    <p class="te-error" id="scfError" role="alert" hidden>نام درس نمی‌تونه خالی باشه.</p>

    <!-- Everything past the name is optional, so it waits behind one summary:
         adding a course takes a name and a tap on «ذخیرهٔ درس». -->
    <details class="scf-more" id="scfMore">
      <summary>جزئیات بیشتر (اختیاری)</summary>

    <div class="scf-grid-2" id="scfCodeCreditsRow">
      <div>
        <label class="te-label" for="scfCode">کد درس (اختیاری)</label>
        <input type="text" id="scfCode" class="te-input" maxlength="24" autocomplete="off" placeholder="CE-204">
      </div>
      <div>
        <label class="te-label" for="scfCredits">تعداد واحد</label>
        <input type="number" id="scfCredits" class="te-input" min="0" max="12" inputmode="numeric" placeholder="۳">
      </div>
    </div>

    <label class="te-label" id="scfInstructorLabel" for="scfInstructor">نام استاد (اختیاری)</label>
    <input type="text" id="scfInstructor" class="te-input" maxlength="60" autocomplete="off" placeholder="دکتر …">

    <div class="te-field">
      <span class="te-label">رنگ نشانگر</span>
      <div class="scf-colors" id="scfColors" role="radiogroup" aria-label="رنگ درس"></div>
    </div>

    <div class="scf-grid-2">
      <div>
        <span class="te-label">تاریخ امتحان (اختیاری)</span>
        <div class="te-due">
          <button type="button" class="te-chip" id="scfExamDateBtn">انتخاب تاریخ امتحان…</button>
          <button type="button" class="te-chip te-clear" id="scfExamDateClear" hidden>پاک کردن</button>
        </div>
      </div>
      <div>
        <label class="te-label" for="scfExamTime">ساعت امتحان (اختیاری)</label>
        <input type="text" id="scfExamTime" class="te-input" dir="ltr" maxlength="5" inputmode="numeric" placeholder="09:00">
        <div class="scf-time-presets" id="scfExamTimePresets">
          <button type="button" class="scf-preset-chip" data-time="08:00">۰۸:۰۰</button>
          <button type="button" class="scf-preset-chip" data-time="10:30">۱۰:۳۰</button>
          <button type="button" class="scf-preset-chip" data-time="13:30">۱۳:۳۰</button>
          <button type="button" class="scf-preset-chip" data-time="15:30">۱۵:۳۰</button>
        </div>
        <p class="te-error" id="scfExamTimeError" role="alert" hidden></p>
      </div>
    </div>

    <div class="scf-grid-2">
      <div>
        <label class="te-label" for="scfExamKind">نوع امتحان (اختیاری)</label>
        <input type="text" id="scfExamKind" class="te-input" maxlength="24" autocomplete="off" placeholder="مثلاً میان‌ترم">
        <div class="scf-time-presets" id="scfExamKindPresets"></div>
      </div>
      <div>
        <label class="te-label" for="scfExamScope">مباحث امتحان (اختیاری)</label>
        <input type="text" id="scfExamScope" class="te-input" maxlength="120" autocomplete="off" placeholder="فصل ۱ تا ۴">
      </div>
    </div>

    <div class="te-field">
      <span class="te-label">جلسات هفتگی (شنبه تا جمعه)</span>
      <div class="scf-sess-builder">
        <div class="scf-bell-presets" id="scfBellPresets" hidden></div>
        <div class="scf-sess-row">
          <select id="scfSessDay" class="te-select" aria-label="روز هفته"></select>
          <select id="scfSessFrom" class="te-select" aria-label="ساعت شروع"></select>
          <select id="scfSessTo" class="te-select" aria-label="ساعت پایان"></select>
        </div>
        <div class="scf-sess-row2">
          <input type="text" id="scfRoomInput" class="te-input" maxlength="40" placeholder="نام کلاس یا دانشکده (اختیاری)">
          <select id="scfSessParity" class="te-select scf-parity-select" aria-label="تناوب هفته">
            <option value="all">هر هفته</option>
            <option value="even">هفتهٔ زوج</option>
            <option value="odd">هفتهٔ فرد</option>
          </select>
          <button type="button" class="te-chip" id="scfAddSessionBtn">+ جلسه</button>
        </div>
        <p class="te-error" id="scfSessError" role="alert" hidden></p>
        <p class="scf-conflict-warn" id="scfSessWarning" role="status" hidden></p>
        <div class="scf-sess-list" id="scfSessionsList"></div>
      </div>
    </div>
    </details>

    <div class="te-actions">
      <button type="submit" class="go" id="scfSaveBtn">ذخیرهٔ درس</button>
      <button type="button" class="skip" id="scfCancelBtn">انصراف</button>
      <button type="button" class="te-chip te-clear" id="scfDeleteBtn" hidden>حذف درس</button>
    </div>
  </form>
</div>
`;
