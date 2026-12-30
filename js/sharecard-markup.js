/* Share-sheet markup — loaded only when the reader opens a share card. */
export const SHARE_HTML = `<div class="overlay" id="shareSheet" hidden>
  <div class="share-panel" role="dialog" aria-modal="true" aria-labelledby="shareTitle">
    <div class="sheet-head">
      <strong id="shareTitle">کارت آمار</strong>
      <button class="r-icon" id="shareClose" aria-label="بستن"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
    </div>
    <div class="share-body">
      <div class="share-preview" id="sharePreview">
        <img id="shareImg" alt="کارت آمار دفتَرچه" hidden>
        <span class="share-spinner" id="shareSpinner" aria-hidden="true" hidden></span>
      </div>
      <!-- The card's settings: a shape row, a colour row, an accent row and the
           numbers row, all built by js/sharecard.js from the same lists the
           painter reads — so the chips on screen are exactly the cards that can
           be drawn. A colour chip wears its palette as data-palette, which is
           what paints its dot and what the canvas reads its colours from — the
           palette table itself is in css/base.css, and the interface's own
           themes are cut from it too.
           Each field is one label over one grid; the column count is the
           field's own (data-cols), the shape row wears the segmented variant
           (is-seg), and the numbers row — the only group holding several
           answers, a checkbox rather than a radio — carries the count of its
           slots and the one-line rule that a fourth pick takes the oldest
           one's place rather than being refused. -->
      <div class="share-style">
        <div class="pick-field is-seg" data-cols="3">
          <div class="pick-head"><span class="pick-label" id="shareLayoutLabel">شکل کارت</span></div>
          <div class="pick-row" id="shareLayoutChips" role="radiogroup" aria-labelledby="shareLayoutLabel"></div>
        </div>
        <div class="pick-field" data-cols="4">
          <div class="pick-head"><span class="pick-label" id="shareThemeLabel">رنگ</span></div>
          <div class="pick-row" id="shareThemeChips" role="radiogroup" aria-labelledby="shareThemeLabel"></div>
        </div>
        <div class="pick-field" data-cols="3">
          <div class="pick-head"><span class="pick-label" id="shareAccentLabel">لهجهٔ رنگ</span></div>
          <div class="pick-row" id="shareAccentChips" role="radiogroup" aria-labelledby="shareAccentLabel"></div>
        </div>
        <div class="pick-field" data-cols="2">
          <div class="pick-head">
            <span class="pick-label" id="shareMetricsLabel">عددهای کارت</span>
            <span class="pick-count" id="shareMetricsCount" aria-live="polite"></span>
          </div>
          <div class="pick-row" id="shareMetricsChips" role="group" aria-labelledby="shareMetricsLabel" aria-describedby="shareMetricsHint"></div>
          <p class="pick-hint" id="shareMetricsHint">تا سه عدد کنار عدد اصلی می‌آد؛ انتخاب چهارم جای قبلی رو می‌گیره.</p>
        </div>
      </div>
      <!-- The two deliveries stay within reach while the settings above scroll:
           the panel is taller than the phone it opens on, and deciding to send
           the card should not mean scrolling to its end first. -->
      <div class="share-footer">
        <p class="share-note" id="shareNote" role="status"></p>
        <div class="share-actions">
          <button type="button" class="share-go" id="shareGo">اشتراک‌گذاری</button>
          <button type="button" class="share-ghost" id="shareDownload">ذخیرهٔ عکس</button>
        </div>
      </div>
    </div>
  </div>
</div>
<!-- ═══ Keyboard Shortcuts Cheat-Sheet ═══ -->
`;
