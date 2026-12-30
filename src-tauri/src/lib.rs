/* دفتَرچه — Windows desktop shell (Tauri / WebView2).

   The web app is the same files as the PWA (www/), loaded in WebView2. The
   shell adds two Windows-only things:

     1. Reminders that do not depend on the page clock. The page sends each
        scheduled reminder (focus end, task reminder) to this process; the
        list is kept on disk and a small timer fires the Windows toast at the
        due time. Closing the window hides it to the tray so that timer keeps
        running; choosing «خروج» really exits.
     2. A tray icon with «نمایش دفتَرچه» / «خروج». */

use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Manager, State, WindowEvent};
use tauri_plugin_notification::NotificationExt;

#[derive(Clone, Serialize, Deserialize)]
struct ScheduledNotification {
    id: String,
    title: String,
    body: String,
    /// Epoch milliseconds; the page sends `Date.getTime()`.
    at: i64,
}

#[derive(Deserialize)]
struct ScheduleRequest {
    id: String,
    title: String,
    body: String,
    at: i64,
}

#[derive(Deserialize)]
struct NotifyRequest {
    title: String,
    body: String,
}

struct Scheduler {
    items: Mutex<Vec<ScheduledNotification>>,
    path: PathBuf,
}

impl Scheduler {
    fn new(path: PathBuf) -> Self {
        let mut items = Vec::new();
        if let Ok(text) = std::fs::read_to_string(&path) {
            if let Ok(list) = serde_json::from_str::<Vec<ScheduledNotification>>(&text) {
                items = list;
            }
        }
        Self {
            items: Mutex::new(items),
            path,
        }
    }

    fn save(&self) {
        let snapshot = match self.items.lock() {
            Ok(items) => items.clone(),
            Err(_) => return,
        };
        if let Ok(text) = serde_json::to_string(&snapshot) {
            let _ = std::fs::write(&self.path, text);
        }
    }
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

const MAX_SCHEDULED_NOTIFICATIONS: usize = 200;
const MAX_ID_CHARS: usize = 128;
const MAX_TITLE_CHARS: usize = 200;
const MAX_BODY_CHARS: usize = 1000;

fn clamp_chars(input: String, max_chars: usize) -> String {
    input.chars().take(max_chars).collect()
}

/* Show a toast immediately. Used by the page for task reminders (the quiet
   due watcher in js/notifications.js) and for any other immediate notice. */
#[tauri::command]
fn desktop_notify(app: tauri::AppHandle, request: NotifyRequest) -> Result<bool, String> {
    app.notification()
        .builder()
        .title(clamp_chars(request.title, MAX_TITLE_CHARS))
        .body(clamp_chars(request.body, MAX_BODY_CHARS))
        .show()
        .map_err(|err| err.to_string())?;
    Ok(true)
}

/* Add or replace a scheduled reminder by id. The id lets pause/resume, a new
   deadline, or closing the reader replace the old reminder instead of piling
   up duplicates. */
#[tauri::command]
fn desktop_schedule_notification(state: State<Scheduler>, request: ScheduleRequest) -> bool {
    let id = clamp_chars(request.id, MAX_ID_CHARS);
    if id.is_empty() {
        return false;
    }
    if let Ok(mut items) = state.items.lock() {
        items.retain(|item| item.id != id);
        if items.len() >= MAX_SCHEDULED_NOTIFICATIONS {
            items.sort_by_key(|item| item.at);
            items.truncate(MAX_SCHEDULED_NOTIFICATIONS - 1);
        }
        items.push(ScheduledNotification {
            id,
            title: clamp_chars(request.title, MAX_TITLE_CHARS),
            body: clamp_chars(request.body, MAX_BODY_CHARS),
            at: request.at,
        });
        drop(items);
        state.save();
        return true;
    }
    false
}

#[tauri::command]
fn desktop_cancel_notification(state: State<Scheduler>, id: String) -> bool {
    if let Ok(mut items) = state.items.lock() {
        let before = items.len();
        items.retain(|item| item.id != id);
        let changed = items.len() != before;
        drop(items);
        if changed {
            state.save();
        }
        return true;
    }
    false
}

#[tauri::command]
fn desktop_quit(app: tauri::AppHandle) {
    app.exit(0);
}

fn show_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![
            desktop_notify,
            desktop_schedule_notification,
            desktop_cancel_notification,
            desktop_quit
        ])
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir());
            let _ = std::fs::create_dir_all(&data_dir);
            let scheduler_path = data_dir.join("notifications.json");
            app.manage(Scheduler::new(scheduler_path));

            // Tray: the window's X hides to here; the reminder timer keeps
            // running because the process stays alive.
            let show_item = MenuItem::with_id(app, "show", "نمایش دفتَرچه", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "خروج", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &quit_item])?;
            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => show_main_window(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _ = tray_builder.build(app)?;

            // One-second timer in the native process, independent of WebView
            // timers (which WebView2 may throttle when the window is hidden).
            let handle = app.handle().clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(Duration::from_secs(1));
                let state = handle.state::<Scheduler>();
                let now = now_ms();
                let due: Vec<ScheduledNotification> = match state.items.lock() {
                    Ok(mut items) => {
                        let (due, rest): (Vec<_>, Vec<_>) =
                            items.drain(..).partition(|item| item.at <= now);
                        *items = rest;
                        due
                    }
                    Err(_) => continue,
                };
                if due.is_empty() {
                    continue;
                }
                for item in &due {
                    let _ = handle
                        .notification()
                        .builder()
                        .title(&item.title)
                        .body(&item.body)
                        .show();
                }
                state.save();
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                // Closing the window hides it to the tray so reminders keep
                // arriving. Real exit is the tray's «خروج» entry.
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running دفتَرچه");
}
