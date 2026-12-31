/* Share-card Studio markup — 2-column lab workspace on desktop, sheet on mobile. */
export const SHARE_HTML = `<div class="overlay" id="shareSheet" hidden>
  <div class="share-panel" role="dialog" aria-modal="true" aria-labelledby="shareTitle">
    <header class="share-head">
      <div class="share-head-text">
        <strong id="shareTitle">استودیوی کارت آمار</strong>
        <span id="shareSubtitle">ظاهر و بخش‌های کارتت رو بساز و منتشر کن</span>
      </div>
      <button type="button" class="share-close" id="shareClose" aria-label="بستن">
        <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
      </button>
    </header>

    <div class="share-studio">
      <!-- Live Preview Stage -->
      <section class="share-stage" aria-label="پیش‌نمایش زندهٔ کارت">
        <div class="share-stage-top">
          <div class="share-range-bar" id="shareRangeBar" role="radiogroup" aria-label="بازهٔ زمانی آمار"></div>
          <span class="share-dims-badge" id="shareDimsBadge" dir="ltr">1080 × 1350</span>
        </div>

        <div class="share-preview" id="sharePreview">
          <img id="shareImg" alt="کارت آمار دفتَرچه" hidden>
          <span class="share-spinner" id="shareSpinner" aria-hidden="true" hidden></span>
        </div>

        <div class="share-footer">
          <p class="share-note" id="shareNote" role="status" aria-live="polite"></p>
          <div class="share-actions">
            <button type="button" class="share-go" id="shareGo">اشتراک‌گذاری</button>
            <button type="button" class="share-ghost" id="shareDownload">ذخیرهٔ عکس</button>
            <button type="button" class="share-copy" id="shareCopy" title="کپی عکس در کلیپ‌بورد">کپی</button>
          </div>
        </div>
      </section>

      <!-- Tabbed Studio Controls -->
      <aside class="share-controls" aria-label="تنظیمات کارت">
        <nav class="share-tabs" role="tablist" aria-label="بخش‌های ویرایش کارت">
          <button type="button" class="share-tab on" data-stab="design" role="tab" aria-selected="true">قالب</button>
          <button type="button" class="share-tab" data-stab="content" role="tab" aria-selected="false">محتوا</button>
          <button type="button" class="share-tab" data-stab="color" role="tab" aria-selected="false">رنگ</button>
          <button type="button" class="share-tab" data-stab="signature" role="tab" aria-selected="false">امضا</button>
        </nav>

        <div class="share-tabs-body">
          <!-- Tab 1: Template & Aspect -->
          <div class="share-pane" data-spane="design" role="tabpanel">
            <div class="st-field">
              <div class="st-head"><span class="st-label">نسبت تصویر</span></div>
              <div class="st-aspect-row" id="shareAspectChips" role="radiogroup" aria-label="نسبت تصویر"></div>
            </div>
            <div class="st-field">
              <div class="st-head"><span class="st-label">سبک چیدمان</span></div>
              <div class="st-template-grid" id="shareTemplateChips" role="radiogroup" aria-label="قالب کارت"></div>
            </div>
          </div>

          <!-- Tab 2: Content & Section Toggles -->
          <div class="share-pane" data-spane="content" role="tabpanel" hidden>
            <div class="st-field">
              <div class="st-head"><span class="st-label">عدد اصلی</span></div>
              <div class="st-chip-grid" id="shareHeroChips" role="radiogroup" aria-label="عدد اصلی کارت"></div>
            </div>
            <div class="st-field">
              <div class="st-head">
                <span class="st-label">آمارهای فرعی</span>
                <span class="st-count" id="shareMetricsCount" aria-live="polite"></span>
              </div>
              <div class="st-metrics-grid" id="shareMetricsChips" role="group" aria-label="آمارهای فرعی"></div>
              <p class="st-hint">تا سه عدد کنار عدد اصلی نمایش داده می‌شود؛ انتخاب چهارم جای قبلی را می‌گیرد.</p>
            </div>
            <div class="st-field">
              <div class="st-head"><span class="st-label">نمایش بخش‌های محتوا</span></div>
              <div class="st-toggles" id="shareContentToggles"></div>
            </div>
          </div>

          <!-- Tab 3: Palette, Paper Mode, Backdrop & Accent -->
          <div class="share-pane" data-spane="color" role="tabpanel" hidden>
            <div class="st-field">
              <div class="st-head"><span class="st-label">حالت کارت</span></div>
              <div class="st-seg" id="sharePaperChips" role="radiogroup" aria-label="روشنایی کارت"></div>
            </div>
            <div class="st-field">
              <div class="st-head"><span class="st-label">سبک پس‌زمینه</span></div>
              <div class="st-chip-grid is-2" id="shareBackdropChips" role="radiogroup" aria-label="سبک پس‌زمینه"></div>
            </div>
            <div class="st-field">
              <div class="st-head"><span class="st-label">لهجهٔ رنگ</span></div>
              <div class="st-accent-row" id="shareAccentChips" role="radiogroup" aria-label="لهجهٔ رنگ"></div>
            </div>
            <div class="st-field">
              <div class="st-head"><span class="st-label">پالت‌های اصلی</span></div>
              <div class="st-swatch-grid" id="shareCoreThemes" role="radiogroup" aria-label="پالت‌های اصلی"></div>
            </div>
            <div class="st-field" id="shareWorldThemesWrap">
              <div class="st-head"><span class="st-label">تم‌های دنیا</span></div>
              <div class="st-swatch-grid" id="shareWorldThemes" role="radiogroup" aria-label="تم‌های دنیا"></div>
            </div>
          </div>

          <!-- Tab 4: Identity, Privacy & Custom Closing Line -->
          <div class="share-pane" data-spane="signature" role="tabpanel" hidden>
            <div class="st-field">
              <div class="st-head"><span class="st-label">حریم خصوصی و امضا</span></div>
              <div class="st-toggles" id="shareSignatureToggles"></div>
            </div>
            <div class="st-field" id="shareClosingField">
              <div class="st-head">
                <label class="st-label" for="shareClosingInput">جملهٔ پایانی دلخواه</label>
                <span class="st-count" id="shareClosingCount">۰ / ۹۰</span>
              </div>
              <input type="text" id="shareClosingInput" class="st-text-input" maxlength="90" placeholder="خالی بگذار تا خودکار نوشته شود…">
              <p class="st-hint">اگر این کادر خالی باشد، دفتَرچه بر اساس آمار همین بازه یک جمله می‌نویسد.</p>
            </div>
          </div>
        </div>
      </aside>
    </div>
  </div>
</div>
`;
