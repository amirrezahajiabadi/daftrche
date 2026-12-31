/* Reader markup — kept out of index.html so a first load that never opens a book
   does not parse or hold ~250 reader nodes. js/app.js injects it into #readerHost
   before js/reader.js is imported. Static, trusted markup; no user data. */
export const READER_HTML = `    <div id="readerView" hidden>
      <header class="reader-ribbon" id="readerRibbon">
        <div class="reader-ribbon-row reader-top">
          <!-- گروه ۱ (راست / Start): سایدبار، بازگشت و مشخصات کتاب -->
          <div class="reader-island-book" role="region" aria-label="مشخصات کتاب">
            <button type="button" class="r-tool-btn has-badge" id="sidebarToggle" aria-label="فهرست، صفحه‌ها و یادداشت‌ها" title="فهرست، صفحه‌ها و یادداشت‌ها (B)" aria-pressed="false" aria-controls="readerSidebar">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
              <span class="r-notes-badge" id="readerNotesBadge" hidden>۰</span>
            </button>
            <button type="button" class="r-back" id="readerBack" title="بازگشت به قفسه"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/><path d="M13 6l6 6-6 6"/></svg> قفسه</button>
            <img class="reader-thumb" id="readerThumb" alt="" hidden>
            <div class="reader-titles">
              <div class="reader-title" id="readerTitle"></div>
              <div class="reader-sub-row">
                <span class="reader-sub" id="readerPct"></span>
                <button type="button" id="goalEdit" hidden aria-hidden="true"></button>
              </div>
            </div>
            <!-- نوار بسیار ظریف ۲.۵ پیکسلی پیشرفت هدف در لبه زیرین جزیره -->
            <div class="goal-bar reader-goal-line" id="goalBar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-label="پیشرفت هدف مطالعهٔ امروز"><div class="goal-track"><i style="width:0%"></i></div></div>
          </div>

          <!-- گروه ۲ (مرکز / Center): میز ابزارها و ورق‌زدن (Island 2) -->
          <div class="reader-island-tools" id="ribbonToolsScroll" role="toolbar" aria-label="ابزارهای مطالعه و پیمایش">
            <!-- بخش ورق‌زدن صفحه -->
            <div class="r-tool-group r-group-nav">
              <button type="button" class="r-tool-btn r-nav-step" id="prevPage" aria-label="صفحهٔ قبل" title="صفحهٔ قبل">‹</button>
              <button type="button" class="dock-page" id="pagePill" aria-haspopup="true" aria-expanded="false" title="پرش به صفحه"><span id="pageLabel"></span></button>
              <button type="button" class="r-tool-btn r-nav-step" id="nextPage" aria-label="صفحهٔ بعد" title="صفحهٔ بعد">›</button>
              <button type="button" class="mark-read r-tool-btn" id="markReadBtn" title="علامت‌گذاری وضعیت مطالعه صفحه" aria-label="وضعیت مطالعه این صفحه">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>
                <span id="markReadText" class="mark-read-label">خواندم</span>
              </button>
            </div>

            <span class="bar-sep" aria-hidden="true"></span>

            <!-- جامدادی (ابزارهای حاشیه‌نویسی) -->
            <div class="r-tool-group r-group-draw" id="drawGroup">
              <button type="button" class="r-tool-btn" id="hlTool" aria-label="هایلایتر (ماژیک)" title="هایلایتر (ماژیک)" aria-pressed="false">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 11-6 6v3h3l6-6"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/><path d="m18 8 2 2"/></svg>
                <i class="hl-indicator" id="hlIndicator" aria-hidden="true"></i>
              </button>
              <button type="button" class="r-tool-btn" id="dockPen" aria-label="قلم تحریری (خودکار)" title="قلم تحریری (خودکار)" aria-pressed="false">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/></svg>
                <i class="pen-indicator" id="penIndicator" aria-hidden="true"></i>
              </button>
              <button type="button" class="r-tool-btn r-extra" id="eraserTool" aria-label="پاک‌کن" title="پاک‌کن — روی خطوط بکش تا پاک شوند" aria-pressed="false">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 20H8.5L3.6 15.1a2 2 0 010-2.8L12.6 3.3a2 2 0 012.8 0l5 5a2 2 0 010 2.8L11 20"/><path d="M8.5 11.5l5.5 5.5"/></svg>
              </button>
              <button type="button" class="r-tool-btn r-extra" id="strokeUndoBtn" aria-label="لغو آخرین علامت (Undo)" title="لغو آخرین علامت (Undo)" disabled>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11"/></svg>
              </button>
              <button type="button" class="r-tool-btn" id="addNoteBtn" aria-label="افزودن یادداشت به این صفحه" title="افزودن یادداشت به این صفحه">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h16v12H9l-5 4z"/><path d="M12 7.5v5"/><path d="M9.5 10h5"/></svg>
              </button>
            </div>

            <span class="bar-sep" aria-hidden="true"></span>

            <!-- ابزار بزرگنمایی و تناسب -->
            <div class="r-tool-group r-group-zoom">
              <button type="button" class="r-tool-btn r-zoom-btn" id="zoomOut" aria-label="کوچک‌نمایی صفحه" title="کوچک‌نمایی (−)">−</button>
              <button type="button" class="zoom-pill" id="zoomVal" title="بازنشانی بزرگ‌نمایی به ۱۰۰٪ (0)" aria-label="درصد بزرگ‌نمایی">۱۰۰٪</button>
              <button type="button" class="r-tool-btn r-zoom-btn" id="zoomIn" aria-label="بزرگ‌نمایی صفحه" title="بزرگ‌نمایی (+)">+</button>
              <button type="button" class="r-tool-btn r-fit-btn" id="fitToggle" aria-label="تناسب با عرض / تمام صفحه" title="تناسب با عرض / تمام صفحه (W)" aria-pressed="false">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4"/></svg>
              </button>
            </div>
          </div>

          <!-- گروه ۳ (چپ / End): هدف، تایمر، نور و تنظیمات -->
          <div class="reader-island-meta" role="region" aria-label="کنترل‌های محیط مطالعه">
            <button type="button" class="goal-chip" id="goalChip" title="تنظیم یا مشاهده هدف روزانه مطالعه">
              <span id="goalChipText"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.6"/></svg><span class="goal-chip-label">هدف</span></span>
            </button>
            <button type="button" class="reader-timer" id="readTimerBtn" title="شروع تایمر مطالعه (T)" aria-pressed="false">
              <svg class="t-ico" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 2"/></svg>
              <span id="timerText">۰:۰۰</span>
            </button>
            <button type="button" class="r-tool-btn mode-light" id="dockMode" aria-label="نور روز" title="تغییر نور صحنه">
              <svg class="m-sun" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>
              <svg class="m-sepia" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.7s6 6.3 6 10.3a6 6 0 11-12 0C6 9 12 2.7 12 2.7z"/></svg>
              <svg class="m-moon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1111.2 3 7 7 0 0021 12.8z"/></svg>
            </button>
            <button type="button" class="r-tool-btn" id="dockSettings" aria-haspopup="dialog" aria-expanded="false" aria-label="تنظیمات مطالعه" title="تنظیمات مطالعه">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8.5" cy="6" r="2"/><circle cx="15.5" cy="12" r="2"/><circle cx="10.5" cy="18" r="2"/></svg>
            </button>
          </div>
        </div>

        <!-- نوار کشوییِ ابزار حاشیه‌نویسی (Sub-Ribbon بالایی / flyout کنار داک) -->
        <div class="reader-subribbon" id="penPop" hidden role="toolbar" aria-label="تنظیمات هایلایتر و قلم">
          <div class="subribbon-inner">
            <div class="penpop-head">
              <span class="penpop-preview" aria-hidden="true"><i id="penPreviewDot"></i></span>
              <span class="penpop-title" id="penPopTitle">هایلایتر</span>
            </div>

            <div class="subribbon-group subribbon-colors-wrap">
              <!-- سطل رنگ‌های هایلایتر -->
              <div class="subribbon-colors palette-swatches" id="hlColorSwatches">
                <button type="button" class="hl-dot hl-yellow sel" data-color="yellow" aria-label="زرد طلایی" title="زرد طلایی"></button>
                <button type="button" class="hl-dot hl-green" data-color="green" aria-label="سبز نعنایی" title="سبز نعنایی"></button>
                <button type="button" class="hl-dot hl-blue" data-color="blue" aria-label="آبی آسمانی" title="آبی آسمانی"></button>
                <button type="button" class="hl-dot hl-pink" data-color="pink" aria-label="صورتی گلاب" title="صورتی گلاب"></button>
                <button type="button" class="hl-dot hl-purple" data-color="purple" aria-label="بنفش یاسی" title="بنفش یاسی"></button>
                <button type="button" class="hl-dot hl-orange" data-color="orange" aria-label="نارنجی هلویی" title="نارنجی هلویی"></button>
                <button type="button" class="hl-dot hl-teal" data-color="teal" aria-label="فیروزه‌ای" title="فیروزه‌ای"></button>
                <button type="button" class="hl-dot hl-red" data-color="red" aria-label="قرمز مرجانی" title="قرمز مرجانی"></button>
                <label class="custom-color-swatch" title="رنگ دلخواه هایلایتر">
                  <input type="color" id="customHlPicker" aria-label="رنگ دلخواه هایلایتر" value="#f6c445">
                </label>
              </div>

              <!-- سطل رنگ‌های قلم تحریری -->
              <div class="subribbon-colors palette-swatches" id="inkColorSwatches" hidden>
                <button type="button" class="hl-dot ink-black sel" data-color="ink-black" aria-label="مشکی تحریری" title="مشکی تحریری"></button>
                <button type="button" class="hl-dot ink-blue" data-color="ink-blue" aria-label="آبی خودکاری" title="آبی خودکاری"></button>
                <button type="button" class="hl-dot ink-red" data-color="ink-red" aria-label="قرمز لاکی" title="قرمز لاکی"></button>
                <button type="button" class="hl-dot ink-green" data-color="ink-green" aria-label="سبز جنگلی" title="سبز جنگلی"></button>
                <button type="button" class="hl-dot ink-purple" data-color="ink-purple" aria-label="بنفش" title="بنفش"></button>
                <button type="button" class="hl-dot ink-brown" data-color="ink-brown" aria-label="قهوه‌ای سپیا" title="قهوه‌ای سپیا"></button>
                <button type="button" class="hl-dot ink-orange" data-color="ink-orange" aria-label="نارنجی" title="نارنجی"></button>
                <button type="button" class="hl-dot ink-white" data-color="ink-white" aria-label="سفید تحریری" title="سفید تحریری"></button>
                <label class="custom-color-swatch" title="رنگ دلخواه قلم">
                  <input type="color" id="customPenColor" aria-label="رنگ دلخواه قلم" value="#1e242b">
                </label>
              </div>
            </div>

            <span class="subribbon-sep" aria-hidden="true"></span>

            <div class="subribbon-group subribbon-widths-wrap">
              <div class="pen-widths" id="penWidths" role="group" aria-label="ضخامت قلم">
                <button type="button" class="pen-width" data-width="thin" aria-label="نازک" title="نازک"><i style="width:4px;height:4px"></i></button>
                <button type="button" class="pen-width on" data-width="medium" aria-label="متوسط" title="متوسط"><i style="width:7px;height:7px"></i></button>
                <button type="button" class="pen-width" data-width="thick" aria-label="پهن" title="پهن"><i style="width:11px;height:11px"></i></button>
                <button type="button" class="pen-width" data-width="xthick" aria-label="خیلی پهن" title="خیلی پهن"><i style="width:15px;height:15px"></i></button>
              </div>
            </div>

            <span class="subribbon-sep" aria-hidden="true"></span>

            <div class="subribbon-group subribbon-actions-wrap">
              <button type="button" class="subribbon-clear" id="clearPageStrokesBtn" title="پاک کردن همهٔ علامت‌های این صفحه" aria-label="پاک کردن همهٔ علامت‌های این صفحه"><span class="clear-icon" aria-hidden="true"><svg class="ico" viewBox="0 0 24 24"><path d="M3 6h18M8 6V4a1 1 0 011-1h6a1 1 0 011 1v2m3 0v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6M10 11v6M14 11v6"/></svg></span><span class="clear-label">پاک کردن</span></button>
              <button type="button" class="subribbon-fold" id="penPopToggle" aria-expanded="true" aria-label="جمع کردن نوار رنگ" title="جمع کردن نوار رنگ">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 15l-6-6-6 6"/></svg>
              </button>
            </div>
          </div>
        </div>

        <!-- پاپ‌آور پرش به صفحه متصل به نوار/داک -->
        <div class="dock-pop dock-pop-page reader-page-pop" id="pagePop" hidden>
          <div class="page-jump-main">
            <input type="number" id="pageJumpInput" min="1" inputmode="numeric" class="page-jump-input" placeholder="شمارهٔ صفحه" aria-label="شماره صفحه">
            <button type="button" class="page-jump-go" id="pageJumpGo">رفتن به صفحه</button>
          </div>
          <div class="page-range-meta">
            <span id="pagePopPct">۰٪</span>
            <input type="range" id="pageRange" min="1" value="1" aria-label="اسلایدر شمارهٔ صفحه">
          </div>
          <div class="page-quick-row">
            <button type="button" class="page-quick-jump" id="firstPageBtn" title="صفحهٔ نخست">اول</button>
            <button type="button" class="page-quick-jump" id="midPageBtn" title="میانهٔ کتاب">میانه</button>
            <button type="button" class="page-quick-jump" id="lastPageBtn" title="صفحهٔ آخر">آخر</button>
          </div>
        </div>

        <div class="reader-tool-tip" id="readerToolTip" role="tooltip" hidden></div>
      </header>

      <!-- نگه‌دارنده‌های سازگاری backward با DOM برای جلوگیری از شکستن هرگونه تست یا کوئری بیرونی -->
      <div id="readerDock" class="reader-dock-bridge" hidden aria-hidden="true"></div>
      <div id="readerFloat" class="reader-float-bridge" hidden aria-hidden="true"></div>

      <button type="button" class="reader-zen-pill" id="zenExitBtn" hidden>نمایش نوار ابزار</button>

      <div class="reader-workspace" id="readerWorkspace">
        <aside class="reader-sidebar" id="readerSidebar" aria-label="ناوبری و یادداشت‌های کتاب" hidden>
          <div class="rsb-head">
            <div class="rsb-tabs" role="tablist" aria-label="بخش‌های سایدبار کتاب">
              <button type="button" class="rsb-tab on" data-rsb-tab="pages" role="tab" aria-selected="true">صفحه‌ها</button>
              <button type="button" class="rsb-tab" data-rsb-tab="toc" role="tab" aria-selected="false">فهرست</button>
              <button type="button" class="rsb-tab" data-rsb-tab="notes" role="tab" aria-selected="false">یادداشت‌ها</button>
            </div>
            <button type="button" class="r-tool-btn rsb-close" id="rsbClose" aria-label="بستن سایدبار">
              <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
            </button>
          </div>
          <div class="rsb-body">
            <div class="rsb-pane" id="rsbPages" role="tabpanel"></div>
            <div class="rsb-pane" id="rsbToc" role="tabpanel" hidden></div>
            <div class="rsb-pane" id="rsbNotes" role="tabpanel" hidden>
              <div class="rsb-notes-actions">
                <button type="button" class="rsb-export-btn" id="rsbNotesExport">خروجی Markdown</button>
              </div>
              <div class="rsb-notes-list" id="rsbNotesList"></div>
            </div>
          </div>
        </aside>

        <button type="button" class="reader-edge-nav prev" id="edgePrevPage" aria-label="صفحهٔ قبل" title="صفحهٔ قبل">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
        </button>
        <button type="button" class="reader-edge-nav next" id="edgeNextPage" aria-label="صفحهٔ بعد" title="صفحهٔ بعد">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>
        </button>

      <div class="reader-stage mode-light" id="readerStage">
        <div class="reader-loading" id="readerLoading" role="status" aria-live="polite" hidden>
          <div class="reader-loading-card">
            <div class="spinner" aria-hidden="true"></div>
            <strong class="reader-loading-title" id="readerLoadingTitle"></strong>
            <span class="reader-loading-sub">در حال آماده‌سازی کتاب…</span>
            <button type="button" class="reader-loading-cancel" id="readerLoadingCancel">بازگشت به کتابخانه</button>
          </div>
        </div>
        <div class="reader-hint" id="readerHint" role="status" hidden>
          <span id="readerHintText">برای هایلایت، قلم رو بردار و روی صفحه بکش</span>
          <span class="reader-hint-x" aria-hidden="true">×</span>
        </div>
        <div class="page-wrap" id="pageWrap">
          <canvas id="pdfCanvas"></canvas>
          <div id="textLayer" class="textLayer"></div>
          <div id="highlightLayer" aria-hidden="true"></div>
          <canvas id="drawLayer" aria-hidden="true"></canvas>
          <div id="pdfFallback" hidden>
            <div class="fallback-note" role="status">
              <span id="fallbackText"></span>
              <button type="button" id="fallbackRetry">نمایشگر داخلی</button>
            </div>
            <iframe id="pdfFrame" title="مطالعهٔ کتاب"></iframe>
          </div>
        </div>
        <div id="hlBar" hidden role="toolbar" aria-label="ابزار هایلایت متن">
          <button type="button" class="hl-dot hl-yellow" data-color="yellow" aria-label="زرد طلایی" title="زرد طلایی"></button>
          <button type="button" class="hl-dot hl-green" data-color="green" aria-label="سبز نعنایی" title="سبز نعنایی"></button>
          <button type="button" class="hl-dot hl-blue" data-color="blue" aria-label="آبی آسمانی" title="آبی آسمانی"></button>
          <button type="button" class="hl-dot hl-pink" data-color="pink" aria-label="صورتی گلاب" title="صورتی گلاب"></button>
          <button type="button" class="hl-dot hl-purple" data-color="purple" aria-label="بنفش یاسی" title="بنفش یاسی"></button>
          <button type="button" class="hl-dot hl-orange" data-color="orange" aria-label="نارنجی هلویی" title="نارنجی هلویی"></button>
          <button type="button" class="hl-dot hl-teal" data-color="teal" aria-label="فیروزه‌ای" title="فیروزه‌ای"></button>
          <button type="button" class="hl-dot hl-red" data-color="red" aria-label="قرمز مرجانی" title="قرمز مرجانی"></button>
          <label class="custom-color-swatch" title="رنگ دلخواه هایلایت">
            <input type="color" id="customHlBarColor" aria-label="رنگ دلخواه هایلایت" value="#f6c445">
          </label>
          <span class="bar-sep" aria-hidden="true"></span>
          <button type="button" class="hlbar-note" id="hlCopyBtn" title="کپی متن انتخاب‌شده" aria-label="کپی متن انتخاب‌شده"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg></button>
          <button type="button" class="hlbar-note" id="hlNoteBtn" title="افزودن یادداشت" aria-label="افزودن یادداشت"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v12H9l-5 4z"/><path d="M8 9h8M8 12.5h5"/></svg></button>
        </div>
        <div class="done-pop" id="donePop" hidden>
          <div class="done-pop-card">
            <span id="donePopChar"></span>
            <p>مطالعهٔ این کتاب کامل شد!</p>
          </div>
        </div>
      </div>
      </div>
    </div>

    <div class="overlay" id="noteOverlay" hidden>
      <div class="name-card" role="dialog" aria-modal="true" aria-labelledby="noteTitle">
        <h2 id="noteTitle">یادداشت</h2>
        <p id="noteForText" class="note-for-text"></p>
        <textarea id="noteInput" rows="4" placeholder="چی به ذهنت رسید؟"></textarea>
        <button class="go" id="noteSave">ذخیره</button>
        <button class="skip" id="noteClose">بی‌خیال</button>
      </div>
    </div>

    <div class="sheet" id="notesSheet" role="dialog" aria-modal="true" aria-labelledby="notesTitle" hidden>
      <div class="sheet-head">
        <strong id="notesTitle">یادداشت‌ها و هایلایت‌ها</strong>
        <div>
          <button class="b-ghost" id="notesExport">خروجی Markdown</button>
          <button class="r-icon" id="notesClose"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
        </div>
      </div>
      <div class="notes-list" id="notesList"></div>
    </div>

    <div class="sheet" id="settingsSheet" role="dialog" aria-modal="true" aria-labelledby="settingsTitle" hidden>
      <div class="sheet-head">
        <strong id="settingsTitle">تنظیمات مطالعه</strong>
        <button class="r-icon" id="settingsClose" aria-label="بستن"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      </div>
      <div class="settings-body">
        <div class="set-row">
          <span class="set-label">نور صحنه</span>
          <div class="set-chips" id="modeChips" role="group" aria-label="حالت نور">
            <button type="button" class="set-chip" data-mode="0">روشن</button>
            <button type="button" class="set-chip" data-mode="1">سپیا</button>
            <button type="button" class="set-chip" data-mode="2">شب</button>
          </div>
        </div>
        <div class="set-row">
          <span class="set-label">روشنایی</span>
          <input type="range" id="readerBright" min="60" max="140" step="5" value="100" aria-label="روشنایی صفحهٔ کتاب">
          <span class="set-val" id="brightVal">۱۰۰٪</span>
        </div>
        <div class="set-row">
          <span class="set-label">تمرکز مطالعه</span>
          <button type="button" class="set-chip wide" id="zenBtn" aria-pressed="false">نمای تمام‌صفحه (F)</button>
        </div>
        <div class="set-row">
          <span class="set-label">نمایشگر</span>
          <button type="button" class="set-chip wide" id="readerEngine">تعویض نمایشگر</button>
        </div>
        <p class="set-hint" id="setHint">روشن برای روز، سپیا برای نور کم و شب برای مطالعه در تاریکی.</p>
      </div>
    </div>

`;
