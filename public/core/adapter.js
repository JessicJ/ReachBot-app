// 业务 HTTP 与公开状态映射的唯一入口；浏览器仅持久化界面偏好。
import {createOperations} from './operations.js';
import {I18N,getLang,setLang,words,languagePreference,profileLanguage} from './i18n.js';

export const VALID_VIEWS=['inbox','tasks','assets','settings'];
export const VALID_FILTERS=['replies','needs_assets','sent','system'];
export const CHANNEL_DEFS=[{id:'media'},{id:'directories'},{id:'appstores'}];
export const ALL_MARKETS=['DE','GB','FR','JP','GLOBAL'].map(code=>({code}));
export const CADENCE_CODES=['daily','weekdays','mwf'];

const messages={
 brief_invalid:['请填写所有语言的文案，并从官网正文连续摘录一段作为证据。','Complete all languages and quote an exact passage from the site text.','全言語を入力し、公式サイト本文をそのまま引用してください。','Alle Sprachen ausfüllen und eine zusammenhängende Textstelle wörtlich zitieren.'],
 mah_pending:['任务仍在处理中，稍后重试会查看原任务的进度。','Still processing. Retry later to check the same task.','処理中です。後でもう一度試すと同じタスクの進捗を確認できます。','Noch in Bearbeitung. Später erneut versuchen, um den Fortschritt zu prüfen.'],
 brief_unavailable:['暂时无法完成任务，请检查网络后重试。原资料已保留。','Check your connection and try again. Saved material is unchanged.','接続を確認して再試行してください。保存済みの内容は維持されます。','Verbindung prüfen und erneut versuchen. Gespeicherte Daten bleiben erhalten.'],
 brief_conflict:['资料已更新。请先保留你的修改，再核对最新版本。','Save your edits separately and review the latest version.','変更を控えてから最新版を確認してください。','Änderungen separat sichern und aktuelle Version prüfen.'],
 site_invalid:['仅支持可公开访问的官网地址，请核对网址和跳转目标。','Check the public URL and redirect destination.','公開 URL と転送先を確認してください。','Öffentliche Adresse und Weiterleitung prüfen.'],

 website_failed:['暂时无法获取官网正文。请检查网络后重试，原资料已保留。','Could not read this public website. Check the URL. Saved data is unchanged.','公開サイトを取得できません。URL を確認してください。','Website nicht erreichbar. URL prüfen. Gespeicherte Inhalte bleiben erhalten.'],
 asset_failed:['请选择 20 MB 以内的 PNG、JPEG、GIF、WebP、MP4 或 WebM 文件。','Choose a PNG, JPEG, GIF, WebP, MP4 or WebM file up to 20 MB.','20 MB 以下の PNG、JPEG、GIF、WebP、MP4、WebM を選択してください。','PNG, JPEG, GIF, WebP, MP4 oder WebM bis 20 MB wählen.'],
 gmail_compile:['钥匙串助手编译失败，请核对 Apple 开发工具和缓存目录。','Check Apple developer tools and the helper cache.','開発ツールとキャッシュを確認してください。','Apple-Entwicklerwerkzeuge und Cache prüfen.'],
 gmail_exec:['钥匙串助手无法启动，请检查应用权限。','Keychain helper failed to start. Check permissions.','キーチェーン補助ツールを起動できません。','Schlüsselbundhilfe konnte nicht starten.'],
 gmail_timeout:['钥匙串操作超时，请留意系统确认窗口后重试。','Keychain timed out. Check the system prompt.','キーチェーンの確認画面を確認してください。','Zeitüberschreitung. Systemdialog prüfen.'],
 gmail_locked:['请先解锁登录钥匙串，再重新连接。','Unlock the login keychain before reconnecting.','ログインキーチェーンを解除してください。','Anmeldeschlüsselbund entsperren.'],
 gmail_cancelled:['已取消钥匙串访问，请重新连接并核对系统提示。','Keychain access cancelled. Reconnect and review the prompt.','アクセスがキャンセルされました。再接続してください。','Zugriff abgebrochen. Erneut verbinden.'],
 gmail_denied:['钥匙串拒绝访问，请检查登录钥匙串的访问权限。','Keychain access denied. Check permissions.','キーチェーンの権限を確認してください。','Schlüsselbundzugriff verweigert. Rechte prüfen.'],
 gmail_vault:['系统钥匙串读写失败，请检查钥匙串状态。','Could not access Keychain. Check its status.','キーチェーンを確認してください。','Schlüsselbund prüfen.'],
 gmail_browser:['无法打开系统默认浏览器，请检查浏览器设置。','Check your default browser settings.','既定ブラウザを確認してください。','Standardbrowser prüfen.'],
 gmail_callback:['本机授权回调启动失败，请重试。','Local callback failed to start. Try again.','ローカル認証を再試行してください。','Lokalen Rückruf erneut starten.'],
 gmail_client:['请导入 Google 桌面应用的客户端 JSON。','Import the Google desktop client JSON.','デスクトップ用 JSON を読み込んでください。','Desktop-Client-JSON importieren.'],
 gmail_reconnect:['请重新连接 Gmail 并确认权限。','Reconnect Gmail and confirm access.','Gmail に再接続してください。','Gmail neu verbinden.'],
 gmail_network:['暂时无法连接 Google，请检查网络后重试。','Check your connection to Google.','Google への接続を確認してください。','Google-Verbindung prüfen.'],
 mail_setup:['请检查桌面应用配置和系统钥匙串权限，再重新授权。','Check the desktop client and keychain access, then reconnect.','デスクトップ設定とキーチェーンを確認し再認証してください。','Desktop-Client und Schlüsselbund prüfen und erneut verbinden.'],
 mail_off:['请在设置中连接 Gmail 并启用发送。','Connect Gmail and enable sending in Settings.','設定で Gmail を接続し送信を有効にしてください。','Gmail in den Einstellungen verbinden und Versand aktivieren.'],
 mail_check:['请检查收件页的发送记录，结果未核实前请勿重发。','Check the Inbox delivery record. Do not resend until verified.','受信箱の送信記録を確認し、確認前の再送はお控えください。','Versand im Posteingang prüfen. Bis zur Klärung nicht erneut senden.'],
 mail_limit:['今日发送额度已用完。','Daily sending limit reached.','本日の送信上限に達しました。','Tageslimit für den Versand erreicht.'],
 mail_sync:['查收未完成，自动跟进暂停。请核实连接后再查收。','Sync failed. Follow-up is paused. Check the connection and sync again.','受信確認が未完了です。接続を確認してください。','Abruf fehlgeschlagen. Verbindung prüfen und erneut abrufen.'],
 automation_prereq_profile:['请先在「产品与素材」确认最新官网档案。','Approve the latest product profile in Product & Assets first.','先に「製品と素材」で最新の製品プロフィールを承認してください。','Bitte zuerst das aktuelle Produktprofil unter Produkt und Medien bestätigen.'],
 automation_prereq_gmail:['请先连接 Gmail 账号。','Connect a Gmail account first.','先に Gmail アカウントを接続してください。','Bitte zuerst ein Gmail-Konto verbinden.'],
 draft_source_required:['当前没有可写稿的新渠道：可能均已备稿、未达到推荐条件，或缺少可用公开邮箱与投稿入口。请先发现新渠道或在「分发任务」核对渠道资料。','No new eligible channels to draft yet: existing channels may already have drafts, miss recommendation criteria, or lack a verified email/form entry. Discover new channels or review them in Distribution.','下書き対象の新規チャネルがありません。作成済み、推奨条件外、または公開メール・フォーム未確認の可能性があります。チャネル検索または配布タスクをご確認ください。','Keine neuen geeigneten Kanäle für Entwürfe: Kanäle haben ggf. bereits Entwürfe, erfüllen die Empfehlungskriterien nicht oder haben keinen bestätigten Kontakt. Bitte Kanäle suchen oder unter Verteilung prüfen.'],
 state_conflict:['页面状态已更新，请点右上角刷新后重试。','The page state has changed. Refresh using the top-right button and try again.','画面の状態が更新されました。右上の更新ボタンを押してから再試行してください。','Der Seitenstatus hat sich geändert. Bitte oben rechts aktualisieren und erneut versuchen.'],
 task_invalid:['请检查分发任务的名称、渠道、市场、时间与每日上限。','Check the task name, channel, markets, schedule time, and daily limit.','タスク名、チャネル、市場、時刻、上限を確認してください。','Aufgabenname, Kanal, Märkte, Zeit und Tageslimit prüfen.'],
 form_invalid:['请检查回执链接（需为有效的 http/https 网址）和备注内容。','Check the receipt URL (valid http/https URL) and notes.','受付URL（有効な http/https URL）とメモを確認してください。','Bestätigungs-URL (gültige http/https-URL) und Notizen prüfen.'],
 form_already_archived:['该表单提交记录已归档，请勿重复归档。','This form submission is already archived.','このフォーム提出はすでにアーカイブ済みです。','Diese Formulareinreichung wurde bereits archiviert.'],
 schedule_unavailable:['定时日程暂未同步成功，设置已保存，可稍后重试同步。','Schedule sync is temporarily unavailable. Your settings are saved; retry syncing later.','予定の同期が一時的に利用できません。設定は保存済みです。後ほど再同期してください。','Zeitplansynchronisierung derzeit nicht verfügbar. Einstellungen wurden gespeichert; später erneut versuchen.'],

 schedule_execution_recorded:['已有计划执行记录，当前已开始或结果待核实。请刷新核对已有记录，不要重复执行。','A saved schedule execution has started or has an unconfirmed result. Refresh and check the existing record; do not repeat the execution.','保存済みの予定実行は開始済み、または結果未確認です。更新して既存の記録を確認し、同じ実行を繰り返さないでください。','Eine gespeicherte Zeitplanausführung wurde gestartet oder ihr Ergebnis ist unbestätigt. Aktualisieren und vorhandenen Eintrag prüfen; die Ausführung nicht wiederholen.'],
 schedule_execution_completed:['已读取到完成的计划执行记录。请核对已有结果，不要重复执行；本次请求的结果未单独确认。','A completed schedule execution record was read. Check the existing result and do not repeat the execution; this request was not independently confirmed.','完了済みの予定実行記録を読み込みました。既存の結果を確認し、同じ実行を繰り返さないでください。今回の要求結果は個別に確認できていません。','Ein abgeschlossener Zeitplanlauf wurde gelesen. Vorhandenes Ergebnis prüfen und die Ausführung nicht wiederholen; diese Anfrage wurde nicht unabhängig bestätigt.'],
 schedule_request_unconfirmed:['本次计划请求的结果尚未确认。请刷新核对已有记录，不要重复执行。','The result of this schedule request is unconfirmed. Refresh and check existing records; do not repeat the execution.','今回の予定要求の結果は未確認です。更新して既存の記録を確認し、同じ実行を繰り返さないでください。','Das Ergebnis dieser Zeitplananfrage ist unbestätigt. Aktualisieren und vorhandene Einträge prüfen; die Ausführung nicht wiederholen.'],
 already_running:['任务已开启，无需重复开启；如需暂停请停止任务。','The task is already active. No need to enable it again; stop it to pause.','タスクは開始済みです。再度開始する必要はありません。一時停止するには停止してください。','Die Aufgabe ist bereits aktiv. Erneutes Starten ist nicht nötig; zum Pausieren stoppen.'],
 tick_unavailable:['当前环境未连接计划执行服务，请刷新核对连接状态。','No schedule execution service is connected. Refresh to check the connection.','予定の実行サービスが接続されていません。更新して接続状態を確認してください。','Kein Dienst zur Zeitplanausführung verbunden. Aktualisieren und Verbindung prüfen.'],
 saved_confirmed:['已保存配置：已确认','Saved configuration: confirmed','保存済み設定：確認済み','Gespeicherte Konfiguration: bestätigt'],
 saved_unconfirmed:['已保存配置：未确认','Saved configuration: unconfirmed','保存済み設定：未確認','Gespeicherte Konfiguration: unbestätigt'],
 saved_confirmation_unknown:['已保存配置：确认状态未知','Saved configuration: confirmation unknown','保存済み設定：確認状態不明','Gespeicherte Konfiguration: Bestätigung unbekannt'],
 temporary_failure:['本次暂时未完成，输入已保留。请刷新核对实际状态后，再重试原操作。','The action could not complete for now. Your input is kept. Refresh to check the actual state before retrying the original action.','今回は完了できませんでした。入力を保持しています。状態を更新して確認してから、元の操作を再試行してください。','Die Aktion konnte vorübergehend nicht abgeschlossen werden. Eingaben bleiben erhalten. Erst aktualisieren und den tatsächlichen Status prüfen, dann die ursprüngliche Aktion wiederholen.'],
 binding_failure:['日程绑定结果待核实，输入已保留。请刷新核对现有日程；仍未绑定时再重试，不会自动重试或重复创建日程。','Schedule binding is unconfirmed. Your input is kept. Refresh to check the existing schedule; retry only if it is still unbound. No automatic retry or duplicate schedule will be created.','予定の登録結果は未確認です。入力を保持しています。更新して既存の予定を確認し、未登録の場合のみ再試行してください。自動再試行や予定の重複作成はしません。','Die Zeitplanbindung ist unbestätigt. Eingaben bleiben erhalten. Bestehenden Zeitplan aktualisieren und prüfen; nur bei weiterhin fehlender Bindung erneut versuchen. Keine automatische Wiederholung oder doppelten Zeitpläne.'],
 config_required:['请先前往设置确认运行配置。','Confirm the runtime configuration in Settings first.','設定で実行設定を確認してください。','Bitte zuerst die Laufkonfiguration in den Einstellungen bestätigen.'],
 environment_unsupported:['当前环境不支持受控运行；仍可查看记录与保存配置。Gmail 发信单独设置。','This environment does not support controlled runs. Records and settings remain available; Gmail is managed separately.','この環境は制御実行に対応していません。記録と設定は利用できます。Gmail は別設定です。','Diese Umgebung unterstützt keine kontrollierten Läufe. Verlauf und Einstellungen bleiben verfügbar; Gmail wird separat eingerichtet.'],
 permission_unverified:['执行时将核实权限；当前权限尚未核实。Gmail 发信单独设置。','Permissions will be checked when executing; they are currently unverified. Gmail is managed separately.','実行時に権限を確認します。現在は未確認です。Gmail は別設定です。','Berechtigungen werden bei Ausführung geprüft; derzeit unbestätigt. Gmail wird separat eingerichtet.'],
 auth_required:['连接权限未通过核实，运行已关闭。请恢复连接后刷新并显式开启。','Connection permissions failed verification and the run was stopped. Restore access, refresh and explicitly enable.','接続権限を確認できず実行を停止しました。接続を復旧し更新して明示的に開始してください。','Verbindungsrechte konnten nicht bestätigt werden; der Lauf wurde gestoppt. Zugriff wiederherstellen, aktualisieren und starten.'],
 reopen_required:['运行日期、配置或执行权已变化，请重新开启并先补查回复。','The run date, configuration or execution ownership changed. Reopen and check replies first.','実行日、設定または実行権が変わりました。再開して返信を確認してください。','Laufdatum, Konfiguration oder Ausführungsrecht geändert. Erneut starten und Antworten prüfen.'],
 other_instance:['其他实例正在持有执行权；请刷新查看状态，或停止任务。','Another instance owns execution. Refresh its status or stop the task.','別のインスタンスが実行中です。状態を更新するか停止してください。','Eine andere Instanz hält das Ausführungsrecht. Status aktualisieren oder stoppen.'],
 bind_unavailable:['当前环境未连接日程绑定服务。','No schedule binding service is connected in this environment.','この環境に予定登録サービスは接続されていません。','In dieser Umgebung ist kein Dienst zur Zeitplanbindung verbunden.'],
 budget:['已达到预算上限；请查看保存的进度与额度。','The budget limit was reached. Review saved progress and allowance.','予算上限に達しました。保存済みの進捗と残量を確認してください。','Budgetlimit erreicht. Gespeicherten Fortschritt und Kontingent prüfen.'],
 timezone_invalid:['请选择有效的运行时区。','Choose a valid runtime timezone.','有効な実行タイムゾーンを選んでください。','Bitte eine gültige Laufzeitzone wählen.'],
 not_due:['当前不在计划触发时间，本次没有开始新任务。','The current time is outside the schedule trigger window; no new work was started.','現在は予定の実行時間外です。新しい処理は開始していません。','Die aktuelle Zeit liegt außerhalb des Auslösefensters; keine neue Arbeit gestartet.'],
 already_processed:['当日计划已领取。请刷新核对已有执行记录；不会重复执行或重放未知结果。','Today’s schedule was already claimed. Refresh and check the existing execution record; it will not repeat or replay unknown results.','本日の予定は実行枠を確保済みです。更新して既存の実行記録を確認してください。実行の繰り返しや不明な結果の再実行はしません。','Der heutige Zeitplan wurde bereits beansprucht. Aktualisieren und vorhandenen Ausführungseintrag prüfen; keine erneute Ausführung oder Wiederholung unbekannter Ergebnisse.'],
 run_blocked:['运行尚未就绪，请按当前状态开启、重开或继续补查。','The run is not ready. Enable, reopen or continue recovery as indicated.','実行準備が未完了です。状態に従い開始、再開、補足確認してください。','Der Lauf ist nicht bereit. Je nach Status starten, erneut öffnen oder Prüfung fortsetzen.'],
 bind_schedule:['绑定现有媒体日程','Bind existing media schedule','既存のメディア予定を登録','Bestehenden Medienzeitplan binden'],
 check_schedule:['检查当前计划','Check current schedule','現在の予定を確認','Aktuellen Zeitplan prüfen'],
 enable_task:['开启任务','Enable task','タスクを開始','Aufgabe starten'],
 reopen_task:['重新开启','Reopen run','再開','Erneut starten'],
 recover_task:['继续补查','Continue reply recovery','返信の補足確認を続行','Antwortprüfung fortsetzen'],
 settings_action:['前往设置','Go to Settings','設定へ','Zu den Einstellungen'],
 stop_action:['停止任务','Stop task','タスクを停止','Aufgabe stoppen'],
 stop_available:['停止会阻止新的工作，保留已有记录。','Stopping blocks new work and preserves saved records.','停止すると新しい処理を防ぎ、記録を保持します。','Stoppen verhindert neue Arbeit und erhält gespeicherte Einträge.'],

 unknown:['未知','Unknown','不明','Unbekannt'],
 current_project:['当前项目','Current project','現在のプロジェクト','Aktuelles Projekt'],
 read_failed:['读取失败；保留的状态已过期，写入已暂停。','Refresh failed; saved view is stale and changes are paused.','読み込みに失敗しました。表示は古く、変更は停止中です。','Aktualisierung fehlgeschlagen. Die Ansicht ist veraltet; Änderungen sind gesperrt.'],
 project_required:['无法确认项目，请从项目入口重新打开。','Project identity is unavailable. Reopen from the project entry.','プロジェクトを確認できません。入口から開き直してください。','Das Projekt ist nicht bestätigt. Bitte über den Projekteinstieg öffnen.'],
 project_changed:['项目已变化，请重新读取当前项目。','The project changed. Reload the current project.','プロジェクトが変更されました。再読み込みしてください。','Das Projekt wurde gewechselt. Bitte neu laden.'],
 phase2:['此操作将在后续版本提供；当前没有保存或修改任何业务数据。','This action is planned for a later version. No business data was saved or changed.','この操作は今後のバージョンで提供予定です。業務データは変更していません。','Diese Aktion folgt in einer späteren Version. Es wurden keine Geschäftsdaten geändert.'],
 failed:['操作未完成，输入已保留，请核实后重试。','The action did not complete. Your input is kept; check and retry.','操作は完了していません。入力を保持しています。確認して再試行してください。','Die Aktion wurde nicht abgeschlossen. Eingaben bleiben erhalten. Bitte prüfen und erneut versuchen.'],
 conflict:['另一窗口已更新配置，草稿已保留。请重读最新基线，核对后再保存。','Another window changed the settings. Your draft is kept. Reload the baseline and review before saving.','別の画面で設定が更新されました。下書きを保持しています。最新の設定を読み直して確認してください。','Ein anderes Fenster hat die Einstellungen geändert. Der Entwurf bleibt erhalten. Bitte den aktuellen Stand laden und prüfen.'],
 running:['请先停止任务，再修改配置。','Stop the task before changing settings.','設定を変更する前にタスクを停止してください。','Bitte die Aufgabe vor dem Ändern der Einstellungen stoppen.'],
 readback_failed:['服务端可能已保存，但回读未完成；未宣告成功。请重读后核对，草稿已保留。','The server may have saved the change, but readback failed. Success is not confirmed. Reload and compare; your draft is kept.','保存された可能性がありますが、再読み込みに失敗しました。成功は未確認です。下書きを保持しています。','Die Änderung wurde möglicherweise gespeichert, aber nicht bestätigt. Bitte neu laden und vergleichen; der Entwurf bleibt erhalten.'],
 busy:['已有操作正在进行，请等待结果。','An action is in progress. Wait for its result.','処理中です。結果をお待ちください。','Eine Aktion läuft. Bitte auf das Ergebnis warten.'],
 no_binding:['此条目没有可核实的处理记录，未修改状态。','This item has no verified action binding. Its state was not changed.','この項目には確認済みの処理情報がありません。状態は変更していません。','Diesem Eintrag fehlt eine bestätigte Zuordnung. Der Status wurde nicht geändert.'],
 no_original:['当前接口仅提供已保存摘要，请通过原信入口查看原文。','Only the saved summary is available. Use the original-message link to read the message.','保存済みの要約のみ表示しています。原文は元のメールへのリンクで確認してください。','Nur die gespeicherte Zusammenfassung ist verfügbar. Den Originaltext bitte über den Nachrichtenlink öffnen.'],
 no_materials:['尚未导入已审查的官网快照。','No reviewed website snapshot has been imported.','確認済みの公式サイトスナップショットは未インポートです。','Es wurde noch kein geprüfter Website-Snapshot importiert.'],
 snapshot:['导入已审查快照，不会实时抓取官网。','Import a reviewed snapshot; this does not fetch the live website.','確認済みスナップショットをインポートします。サイトを新たに取得しません。','Import eines geprüften Snapshots; die Website wird nicht live abgerufen.'],
 stopped:['任务已关闭','Task stopped','タスク停止中','Aufgabe gestoppt'],
 running_status:['受控运行中','Controlled run active','制御された実行中','Kontrollierter Lauf aktiv'],
 recovering:['需要补查停用期间的回复，请点击继续补查。','Reply recovery is required. Choose Continue reply recovery.','停止中の返信確認が必要です。補足確認を続行してください。','Antwortprüfung erforderlich. Bitte die Prüfung fortsetzen.'],
 completed:['本次执行已完成','Execution completed','今回の実行完了','Lauf abgeschlossen'],
 started:['执行已开始，结果待核实','Execution started; result unconfirmed','実行開始・結果未確認','Lauf begonnen; Ergebnis unbestätigt'],
 ready:['草稿检查完成；尚未投递','Draft checked; not submitted','下書き確認済み・未送信','Entwurf geprüft; nicht eingereicht'],
 pending_materials:['等待图片材料','Waiting for image materials','画像素材待ち','Bildmaterial fehlt'],
 pending_verification:['仍需核实','Needs verification','確認が必要','Prüfung erforderlich'],
 rejected:['稿件未通过','Draft rejected','下書き未承認','Entwurf abgelehnt'],
 format_failed:['格式需要修改','Format needs changes','形式の修正が必要','Format muss angepasst werden'],
 sent:['已有提交凭据','Submission receipt saved','提出記録あり','Einreichungsbeleg gespeichert'],
 automatic_ack:['自动回执','Automatic receipt','自動受信確認','Automatische Bestätigung'],
 editorial_reply:['编辑回复','Editor reply','編集部からの返信','Redaktionsantwort'],
 bounce:['退信','Delivery failure','配信エラー','Unzustellbar'],
 user_reply:['用户已接手','Taken over by user','ユーザー対応中','Vom Nutzer übernommen'],
 uncertain:['含义待核实','Meaning unverified','内容の確認が必要','Bedeutung ungeprüft'],
 pending_form:['表单尚未提交','Form not submitted','フォーム未提出','Formular nicht eingereicht'],
 skipped:['暂时跳过，记录保留','Temporarily skipped; history kept','一時的にスキップ・履歴保持','Vorübergehend übersprungen; Verlauf bleibt'],
 ledger_action:['编辑部处理记录','Editorial action record','編集部の処理記録','Redaktioneller Bearbeitungsstand'],
 image_requirement:['所需图片','Required image','必要な画像','Benötigtes Bild'],
 restore_note:['仅重新核对受控图片；不会提交稿件或补齐真实素材。','Recheck controlled images only; no submission or real asset upload.','制御用画像のみを再確認します。原稿の提出や実素材の追加は行いません。','Nur kontrollierte Bilder erneut prüfen; keine Einreichung oder echten Uploads.'],
 draft_guide:['请核对稿件与素材；正式发送保持关闭。','Review the draft and its materials; formal sending remains off.','下書きと素材を確認してください。正式送信は無効のままです。','Bitte Entwurf und Materialien prüfen; der reguläre Versand bleibt deaktiviert.'],
 intent_guide:['保留记录，不重复提交；待确认结果仅核实。','Keep the record and do not submit again; only verify unconfirmed results.','記録を保持し、再提出しないでください。未確認の結果は確認のみ行ってください。','Den Datensatz behalten und nicht erneut einreichen; unbestätigte Ergebnisse nur prüfen.'],
 schedule_not_due:['当前未触发计划，可能未到时间、已经执行或尚未开启。','The schedule did not trigger: it may not be due, already ran, or be stopped.','予定は実行されませんでした。時刻前、実行済み、または停止中です。','Der Zeitplan wurde nicht ausgelöst: noch nicht fällig, bereits ausgeführt oder gestoppt.'],
 schedule_unknown:['计划绑定尚未确认，请刷新核对。','Schedule binding is not confirmed. Refresh to check.','予定の登録は未確認です。再読み込みして確認してください。','Die Zeitplanbindung ist noch nicht bestätigt. Bitte aktualisieren.'],
 no_run:['尚无执行记录','No execution recorded','実行履歴なし','Noch kein Lauf erfasst'],
 searching:['搜索中','Searching','検索中','Suche läuft'],
 budget_paused:['预算用完搜索未完','Paused at budget limit','予算上限で一時停止','Am Budgetlimit pausiert'],
 pending:['搜索结束但有待处理','Search finished; items pending','検索完了・要対応あり','Suche beendet; offene Einträge'],
 ended:['本轮结束','Round finished','今回の検索完了','Runde beendet'],
 waiting:['等待新选题','Waiting for a new topic','新しいテーマ待ち','Wartet auf neues Thema'],
 saved:['配置已保存并回读，任务保持关闭。','Settings saved and read back; the task remains stopped.','設定を保存して再確認しました。タスクは停止中です。','Einstellungen gespeichert und bestätigt; die Aufgabe bleibt gestoppt.']
 ,refresh:['刷新状态','Refresh status','状態を更新','Status aktualisieren']
 ,read_ready:['只读状态已同步','Read-only state synchronized','読み取り専用の状態を更新済み','Schreibgeschützten Status aktualisiert']
 ,loading:['正在读取状态','Loading state','状態を読み込み中','Status wird geladen']
 ,market_invalid:['请核对选择的国家和排除范围。','Check your market selection and exclusions.','市場の選択と除外範囲を確認してください。','Bitte Märkte und Ausschlüsse prüfen.']
 ,last_success:['最后成功读取','Last successful refresh','最終成功日時','Zuletzt erfolgreich geladen']
};
const errorKeys={AUTOMATION_CONFLICT:'state_conflict',AUTOMATION_PREREQ_PROFILE:'automation_prereq_profile',AUTOMATION_PREREQ_GMAIL:'automation_prereq_gmail',MAH_SCHEDULE_UNAVAILABLE:'schedule_unavailable',TASK_CONFLICT:'state_conflict',TASK_NOT_FOUND:'state_conflict',TASK_INVALID:'task_invalid',FORM_INVALID:'form_invalid',FORM_ALREADY_ARCHIVED:'form_already_archived',FORM_TARGET_NOT_FOUND:'no_binding',FORM_NOT_MANUAL:'state_conflict',ASSET_CONFLICT:'state_conflict',MAH_PENDING:'mah_pending',OUTREACH_CONFLICT:'state_conflict',OUTREACH_INVALID:'brief_invalid',DRAFT_CONFLICT:'state_conflict',DRAFT_INVALID:'brief_invalid',DRAFT_SOURCE_REQUIRED:'draft_source_required',AI_UNAVAILABLE:'brief_unavailable',MARKET_INVALID:'market_invalid',GMAIL_HELPER_BUILD:'gmail_compile',GMAIL_HELPER_EXEC:'gmail_exec',GMAIL_HELPER_TIMEOUT:'gmail_timeout',
 GMAIL_KEYCHAIN_CANCELLED:'gmail_cancelled',GMAIL_KEYCHAIN_LOCKED:'gmail_locked',GMAIL_KEYCHAIN_DENIED:'gmail_denied',GMAIL_KEYCHAIN_UNAVAILABLE:'gmail_vault',
 GMAIL_CALLBACK_UNAVAILABLE:'gmail_callback',GMAIL_BROWSER_UNAVAILABLE:'gmail_browser',GMAIL_CLIENT_INVALID:'gmail_client',GMAIL_AUTH_REQUIRED:'gmail_reconnect',GMAIL_UNAVAILABLE:'gmail_network',ACTION_BUSY:'busy',
 WEBSITE_FETCH_FAILED:'website_failed',WEBSITE_INVALID:'site_invalid',BRIEF_CONFLICT:'brief_conflict',BRIEF_INVALID:'brief_invalid',BRIEF_UNAVAILABLE:'brief_unavailable',ASSET_INVALID:'asset_failed',BODY_TOO_LARGE:'asset_failed',
 MAIL_LIMIT:'mail_limit',MAIL_DUPLICATE:'mail_check',MAIL_DISABLED:'mail_off',MAIL_ACCOUNT_CHANGED:'mail_setup',MAIL_SYNC_FAILED:'mail_sync',MAIL_SOURCE_CHANGED:'state_conflict',
PRODUCT_CONFLICT:'conflict',SCHEDULE_TRIGGER_UNAVAILABLE:'tick_unavailable',INTERNAL_ERROR:'temporary_failure',REQUEST_FAILED:'temporary_failure',SCHEDULE_BIND_FAILED:'binding_failure',CONFIG_REQUIRED:'config_required',FORMAL_DISABLED:'environment_unsupported',AUTH_REQUIRED:'auth_required',RUN_STOPPED:'run_blocked',RUN_DAY_CHANGED:'reopen_required',RUN_CONFIG_CHANGED:'reopen_required',RUN_RECOVERY_REQUIRED:'recovering',RUN_BUSY:'other_instance',SCHEDULE_BIND_UNAVAILABLE:'bind_unavailable',CONFIG_CONFLICT:'conflict',CONFIG_RUNNING:'running',BUDGET_EXHAUSTED:'budget',READBACK_FAILED:'readback_failed',READ_FAILED:'read_failed',READ_REQUIRED:'read_failed',PROJECT_MISMATCH:'project_required',PROJECT_REQUIRED:'project_required',PROJECT_CHANGED:'project_changed',CONFIG_INVALID:'failed'};
export function adapterErrorText(reason){return adapterText(reason?.key??errorKeys[reason?.code]??'failed');}
export function adapterText(key){return words(...(messages[key]??messages.unknown));}
const clone=value=>structuredClone(value);
const safeUrl=value=>{try{const u=new URL(value);return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password?u.href:null;}catch{return null;}};
const time=value=>value&&Number.isFinite(new Date(value).getTime())?new Date(value).toLocaleString():adapterText('unknown');
const status=value=>messages[value]?adapterText(value):adapterText('pending_verification');

// 所有属性都有实际核验依据且数量满足，才视为匹配；未知属性不能推定合格。
export function matchingAssets(requirement,assets){
 if(!requirement||!Number.isSafeInteger(requirement.count)||requirement.count<1||!Number.isSafeInteger(requirement.width)||!Number.isSafeInteger(requirement.height)||typeof requirement.format!=='string')return [];
 const found=assets.filter(a=>a.format===requirement.format&&a.width===requirement.width&&a.height===requirement.height&&a.purpose===requirement.purpose&&typeof a.fileDigest==='string'&&/^[a-f0-9]{64}$/.test(a.fileDigest)&&typeof a.verification==='string'&&a.verification.trim());
 return found.length>=requirement.count?found:[];
}

export function mapDailySnapshot(report){
 if(!report)return null;
 const allowance=(used,limit)=>({used,limit,remaining:Number.isFinite(used)&&Number.isFinite(limit)?Math.max(0,limit-used):null});
 return {date:report.date,generatedAt:report.generatedAt,realMail:report.realMail,deliverySummary:{...report.deliverySummary},replies:{counts:{...report.replies?.counts},editorialReplyCount:report.replies?.editorialReplyCount??null,zeroConfirmed:report.replies?.zeroConfirmed===true,complete:report.replies?.threads?.length>0&&report.replies.threads.every(item=>item.complete),messages:(report.replies?.messages??[]).map(item=>({editorialName:item.editorialName,kind:item.kind,summary:item.summary,action:item.action,receivedAt:item.receivedAt,originalUrl:safeUrl(item.originalUrl)}))},deliveries:(report.deliveries??[]).map(item=>({editorialName:item.editorialName,topicName:item.topicName,kind:item.kind,language:item.language,status:item.status,reason:item.reason,sentAt:item.sentAt,createdAt:item.createdAt,verified:Boolean(item.receipt)})),todos:(report.todos??[]).map(item=>({editorialName:item.editorialName,action:item.action,summary:item.summary,materials:(item.materials??[]).map(material=>({purpose:material.purpose,format:material.format,width:material.width,height:material.height,count:material.count}))})),exceptions:(report.exceptions??[]).map(item=>({editorialName:item.editorialName,reason:item.reason,action:item.action})),markets:(report.markets??[]).map(item=>({market:item.market,state:item.state,stateLabel:status(item.state),added:item.added,submitted:item.submitted,skipped:(item.skipped??[]).map(skip=>({editorialName:skip.editorialName,reason:skip.reason}))})),allowance:{deliveries:allowance(report.usage?.deliveryUsed,report.usage?.deliveryLimit),dailyCalls:allowance(report.usage?.dailyUsed,report.usage?.dailyLimit)}};
}
export function createWorkbenchAdapter({fetch:fetcher=globalThis.fetch,location:loc=globalThis.location,storage=globalThis.localStorage,history:navHistory=globalThis.history,clipboard=globalThis.navigator?.clipboard,saveBlob=browserSaveBlob,readTimeoutMs=8000}={}){
 let epoch=0,sequence=0,baseline=null,baselineVersion=null,readPromise=null;
 let entryPageId=globalThis.performance?.getEntriesByType?.('navigation')?.[0]?.serverTiming?.find(t=>t.name==='entry')?.description??null,entrySessionId=null;

 // Nested writes share the page's operation until the complete user action settles.
 let operation=null;
 function beginEntryOperation(){
  if(!entrySessionId)return;
  const current=operation??={id:crypto.randomUUID(),count:0};
  current.count++;
  state.entryBusy=true;
  return ()=>{
   if(--current.count)return;
   operation=null;
   state.entryBusy=false;
   // Loss of this notification is covered by expiry on the host. Never retry a business write.
   void fetcher('/__project-entry',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(3000),
    headers:{'x-entry-finished':current.id}}).catch(()=>{});
  };
 }
 const readbackToken=Symbol('write-readback');
 const productId=()=>new URL(loc.href).searchParams.get('productId')||'default';
 const expectedProject=()=>{try{return new URL(loc.href).searchParams.get('projectId');}catch{return null;}};
 const state={currentProjectId:expectedProject(),projectEpoch:0,currentView:'inbox',channelFilter:'all',inboxFilter:'replies',selectedMessageId:null,assetFilter:'all',projects:{},raw:null,loading:false,readFailed:false,lastSuccess:null,error:null,saving:false,reading:0,conflicted:false,trusted:false};
 let operations=createOperations(),selectedProduct=productId(),readbackTail=Promise.resolve();
 const changedOwner=()=>expectedProject()!==state.currentProjectId||selectedProduct!==productId();
 const uiKey=()=>`domore_workbench_ui_v1:${expectedProject()??'unbound'}`;
 function persistUiState(){try{storage?.setItem(uiKey(),JSON.stringify({uiLanguage:languagePreference(),currentView:state.currentView,inboxFilter:state.inboxFilter,channelFilter:state.channelFilter,assetFilter:state.assetFilter}));}catch{}}
 function restoreUiState(){try{const saved=JSON.parse(storage?.getItem(uiKey())??'null');if(saved){if(saved.uiLanguage==='system'||Object.hasOwn(I18N,saved.uiLanguage))setLang(saved.uiLanguage);if(VALID_VIEWS.includes(saved.currentView))state.currentView=saved.currentView;if(VALID_FILTERS.includes(saved.inboxFilter)&&saved.inboxFilter!=='system')state.inboxFilter=saved.inboxFilter;if(['all',...CHANNEL_DEFS.map(c=>c.id)].includes(saved.channelFilter))state.channelFilter=saved.channelFilter;if(['all','screenshot','video','brand'].includes(saved.assetFilter))state.assetFilter=saved.assetFilter;}}catch{}const hash=loc?.hash?.slice(1);if(VALID_VIEWS.includes(hash))state.currentView=hash;}
 function error(code,key,extra={}){return Object.assign(new Error(adapterText(key)),{code,key,...extra});}
 function clearProject(){operations=createOperations();selectedProduct=productId();readbackTail=Promise.resolve();epoch++;sequence++;readPromise=null;baseline=null;baselineVersion=null;state.currentProjectId=expectedProject();state.projectEpoch=epoch;state.projects={};state.raw=null;state.lastSuccess=null;state.trusted=false;state.conflicted=false;state.readFailed=false;state.error=null;state.selectedMessageId=null;state.loading=false;state.saving=false;}
 function rejectIdentity(code='PROJECT_MISMATCH'){clearProject();state.readFailed=true;state.error=error(code,'project_required');throw state.error;}
 const identityError=cause=>['PROJECT_MISMATCH','PROJECT_REQUIRED','PROJECT_CHANGED'].includes(cause?.code);
 function assertOwner(owner,ownEpoch){if(changedOwner()||state.currentProjectId!==owner||epoch!==ownEpoch){if(changedOwner())clearProject();throw error('PROJECT_CHANGED','project_changed');}}
 function mapProject(raw){
  const metadata=raw?.product??raw?.products?.find(p=>p.id===productId());
  const removed=new Set(raw?.removedSnapshotAssets??[]);
  const pack=raw?.materials?.package,assets=(pack?.screenshots??[]).filter(s=>!removed.has(s.id)).map(s=>({...s,role:'general',preferred:false,revision:0,...raw.snapshotAssetPreferences?.[s.id],snapshotVersion:raw.materials.version,type:'screenshot',title:s.purpose||s.id,specs:s.format&&s.width&&s.height?`${s.format.toUpperCase()} · ${s.width} × ${s.height}`:adapterText('unknown')}));
  const drafts=raw?.writing?.drafts??[],intents=raw?.submission?.intents??[],runs=raw?.ledger?.runs??[];
  const byDraft=new Map(intents.map(i=>[i.draftId,i]));
  const mapped=[];
  if(raw?.automation?.pausedReason==='website_updated'){
   mapped.push({id:'automation:website_updated',outreachKind:'website_update',channel:'media',category:'needs_assets',
    media:metadata?.name??adapterText('current_project'),country:'',time:raw.automation.pausedAt??raw.library?.site?.at??null,email:'',
    status:words('官网已更新 · 待确认','Website updated · Review needed','公式サイト更新・要確認','Website aktualisiert · Prüfung nötig'),
    summary:words('检测到官网内容变化并已生成新版档案；确认前已暂停自动写稿与新发信，已发邮件仍正常查收。','Website changes were detected and a new profile draft is ready. Auto-drafting and new sending are paused until confirmed; reply checks continue.','公式サイトの変更を検出し新しい下書きを作成しました。確認まで新規作成と送信を一時停止しています。','Website-Änderungen erkannt. Automatisches Entwerfen und Senden pausieren bis zur Bestätigung.'),
    unread:false});
  }
  const liveCandidates=new Map((raw?.live?.candidates??[]).map(c=>[c.id,c]));
  const formArchives=raw?.formArchives??[];
  const archiveByIntent=new Map(formArchives.filter(a=>a.targetKind==='intent').map(a=>[a.targetId,a]));
  const archiveByCandidate=new Map(formArchives.filter(a=>a.targetKind==='candidate').map(a=>[a.targetId,a]));
  const threadIds=new Set((raw?.mail?.threads??[]).map(t=>t.candidateId));
  const activeJobIds=new Set((raw?.mail?.outreach?.jobs??[]).filter(j=>['queued','sending','sent','unknown'].includes(j.status)).map(j=>j.candidateId));
  const minScore=raw?.automation?.minEditorialScore??75;
  for(const d of raw?.mail?.outreach?.drafts??[]){
   const c=liveCandidates.get(d.candidateId);
   if(!c||d.stale||['submitted','skipped'].includes(c.status)||c.quality?.closed||threadIds.has(d.candidateId)||activeJobIds.has(d.candidateId))continue;
   if(d.kind==='form'){
    if(archiveByCandidate.has(d.candidateId))continue;
    mapped.push({id:'outreach-form:'+d.candidateId,outreachKind:'form',outreachCandidateId:d.candidateId,channel:'directories',category:'needs_assets',
     media:c.name,country:d.market??c.market??'',time:d.at??null,email:'',
     status:words('表单稿件已就绪','Form copy ready','フォーム原稿準備完了','Formular-Entwurf bereit'),
     summary:d.subject||words('在线表单无法自动提交，请复制已准备的文案前往网站提交。','Online forms require manual submission. Copy the prepared text and submit on the site.','オンラインフォームは手動提出が必要です。準備済みの文案をコピーして提出してください。','Online-Formulare erfordern manuelle Einreichung. Vorbereiteten Text kopieren und einreichen.'),
     unread:false});
   }else if(d.review?.checked===true&&((d.review.issues?.length??0)>0||(Number.isFinite(d.review.editorial?.score)&&d.review.editorial.score<minScore))){
    const score=d.review.editorial?.score;
    const reason=(d.review.issues??[]).join('；')||(Number.isFinite(score)?words('独立审稿评分 '+score+' / 100，未达自动发信门槛，建议人工审阅或改写。','Editorial review scored '+score+'/100, below the auto-send bar. Review or revise before sending.','独立レビューが '+score+'/100 点のため自動送信を保留しました。確認または修正してください。','Redaktionelle Prüfung: '+score+'/100 (unter dem Auto-Versand-Wert). Vor dem Senden prüfen.'):'');
    mapped.push({id:'outreach-review:'+d.candidateId,outreachKind:'exception',outreachCandidateId:d.candidateId,channel:'media',category:'needs_assets',
     media:c.name,country:d.market??c.market??'',time:d.at??null,email:d.to??'',
     status:words('稿件需人工处理','Draft needs review','原稿の要確認','Entwurf prüfen'),
     summary:reason,unread:false});
   }
  }
  for(const archive of formArchives){
   if(archive.targetKind!=='candidate')continue;
   const candidate=liveCandidates.get(archive.targetId);
   mapped.push({id:'form-archive:'+archive.id,formArchiveId:archive.id,outreachCandidateId:archive.targetId,channel:archive.channel,category:'sent',
    media:archive.mediaName,country:candidate?.market??'',time:archive.submittedAt,email:'',
    status:words('表单已归档','Form archived','フォーム提出済み','Formular archiviert'),
    summary:archive.notes||words('已通过网页表单人工提交并归档。','Submitted manually via web form and archived.','手動フォーム提出をアーカイブしました。','Manuell per Webformular eingereicht und archiviert.'),
    original:'',originalUrl:safeUrl(archive.receiptUrl)||safeUrl(archive.submitUrl),formArchive:clone(archive),unread:false});
  }
  for(const thread of raw?.mail?.threads??[]){
   const replies=thread.replies??[];
   const uncertain=thread.status==='unknown'||thread.followupStatus==='unknown';
   const latest=replies.at(-1);
   mapped.push({id:'gmail:'+thread.candidateId,gmailCandidateId:thread.candidateId,channel:'media',
    category:uncertain?'needs_assets':replies.length?'replies':'sent',media:thread.name||thread.to,
    country:'',time:latest?.at??thread.at,email:thread.to,
    status:uncertain?words('结果待核实','Delivery unconfirmed','送信未確認','Versand unbestätigt'):replies.length?words('收到消息','Message received','メッセージ受信','Nachricht erhalten'):words('已发送','Sent','送信済み','Gesendet'),
    summary:latest?.text||thread.subject||'',unread:false});
  }
  for(const thread of raw?.replies?.threads??[])for(const [index,m]of (thread.messages??[]).entries()){
   mapped.push({id:`reply:${thread.intentId}:${index}`,channel:'media',category:m.kind==='automatic_ack'?'system':'replies',media:thread.editorialName,country:'',time:m.receivedAt??null,email:'',status:status(m.kind),summary:m.summary??'',original:'',originalUrl:safeUrl(m.originalUrl),originalUnavailable:true,pitch:'',unread:false,action:m.action??''});
  }
  for(const d of drafts){
   if(byDraft.has(d.id)&&['sent','confirmed'].includes(byDraft.get(d.id).status))continue;
   const requirements=(d.missingMaterials??[]).map((r,i)=>{const candidates=matchingAssets(r,assets);return {id:`${d.id}:${i}`,kind:'asset',title:r.purpose||adapterText('image_requirement'),desc:[r.format?.toUpperCase()??adapterText('unknown'),r.width&&r.height?`${r.width} × ${r.height}`:adapterText('unknown'),String(r.count??adapterText('unknown'))].join(' · '),done:false,hasLibraryCandidates:candidates.length>0,candidateIds:candidates.map(a=>a.id),requirement:clone(r)};});
   mapped.push({id:`draft:${d.id}`,draftId:d.id,channel:'media',category:d.status==='pending_materials'?'needs_assets':'system',actionType:d.status==='pending_materials'?'missing_assets':null,media:d.editorialName,country:'',time:null,email:'',status:status(d.status),summary:status(d.status)+' · '+adapterText(d.status==='pending_materials'?'restore_note':'draft_guide'),original:'',pitch:[d.title,d.body].filter(Boolean).join('\n\n'),requirements,restoreAvailable:d.status==='pending_materials',unread:false});
  }
  for(const i of intents){
   const archived=i.status==='pending_form'?archiveByIntent.get(i.id):null;
   if(archived){
    mapped.push({id:`intent:${i.id}`,intentId:i.id,channel:archived.channel||'media',category:'sent',actionType:null,media:i.editorialName,country:'',time:archived.submittedAt,email:'',status:words('表单已归档','Form archived','フォーム提出済み','Formular archiviert'),summary:archived.notes||words('已通过网页表单人工提交并归档。','Submitted manually via web form and archived.','手動フォーム提出をアーカイブしました。','Manuell per Webformular eingereicht und archiviert.'),original:'',originalUrl:safeUrl(archived.receiptUrl)||safeUrl(archived.submitUrl),pitch:(i.formPackage?.fields??[]).find(f=>f.key==='body')?.value??'',formArchive:clone(archived),unread:false});
    continue;
   }
   const intentStatus=status(['sent','confirmed'].includes(i.status)?'sent':i.status);
   mapped.push({id:`intent:${i.id}`,intentId:i.id,channel:'media',category:['sent','confirmed'].includes(i.status)?'sent':i.status==='pending_form'?'needs_assets':'system',actionType:i.status==='pending_form'?'manual_form':null,media:i.editorialName,country:'',time:i.updatedAt||i.createdAt||null,email:'',status:intentStatus,summary:intentStatus+' · '+adapterText('intent_guide'),original:'',pitch:i.status==='pending_form'?'':(i.formPackage?.fields??[]).find(f=>f.key==='body')?.value??'',formFields:(i.formPackage?.fields??[]).filter(f=>f&&['title','body','displayName','signature','productUrl'].includes(f.key)&&typeof f.value==='string').map(f=>({...f})),attachments:(i.formPackage?.attachments??[]).filter(a=>a&&typeof a.id==='string').map(a=>({id:a.id,title:a.title,downloadAvailable:a.downloadAvailable===true})),submitUrl:safeUrl(i.formPackage?.submitUrl),unread:false});
  }
  for(const run of runs)for(const editorial of run.editorials??[]){
   if(editorial.intent||!['ready','pending_materials','pending_verification','temporary_skip'].includes(editorial.status))continue;
   const record=editorial.entries?.find(e=>e.record.id===editorial.preferredRecordId)?.record??editorial.entries?.[0]?.record;
   mapped.push({id:`ledger:${run.id}:${editorial.id}`,roundId:run.id,editorialId:editorial.id,channel:'media',category:'system',media:editorial.name,country:record?.market??run.market??'',time:editorial.disposition?.createdAt||run.updatedAt||null,email:record?.address??'',status:editorial.status==='temporary_skip'?adapterText('skipped'):adapterText('ledger_action'),summary:editorial.disposition?.reason??record?.decision?.rationale??'',original:'',pitch:'',unread:false,dispositionAvailable:true});
  }
  const config=raw?.config??null,control=raw?.runControl,execution=raw?.schedule?.execution;
  return {id:state.currentProjectId,name:metadata?.name??adapterText('current_project'),avatar:'D',domain:metadata?.domain??'',siteUrl:metadata?.siteUrl??pack?.pages?.[0]?.url??'',signature:metadata?.signature??'DoMore Team',productId:productId(),automation:raw?.automation??null,live:raw?.live,metadata,library:raw?.library,gmail:raw?.gmail,mail:raw?.mail,canImportSnapshot:raw?.canImportSnapshot??productId()==='default',timezone:config?.timezone??'',settingsLocked:Boolean(control?.controlledEnabled||control?.effectiveEnabled),siteSynced:Boolean(raw?.materials),syncedAt:raw?.materials?.createdAt?time(raw.materials.createdAt):adapterText('unknown'),config,configVersion:raw?.configVersion??null,materialHistory:raw?.materialHistory??[],today:mapDailySnapshot(raw?.today),budget:control?.budget?{day:control.budget.day,run:{used:control.budget.runUsed,limit:control.budget.runLimit,remaining:Math.max(0,control.budget.runLimit-control.budget.runUsed)},daily:{used:control.budget.dailyUsed,limit:control.budget.dailyLimit,remaining:Math.max(0,control.budget.dailyLimit-control.budget.dailyUsed)}}:null,reports:raw?.reports?{history:raw.reports.history.map(item=>({id:item.id,date:item.date,status:item.status,createdAt:item.createdAt,generatedAt:item.generatedAt,report:mapDailySnapshot(item.report)}))}:null,
   facts:{summary:pack?.pages?.[0]?.excerpt??adapterText('no_materials'),capabilities:(pack?.capabilities??[]).map(x=>x.text),scenarios:(pack?.scenarios??[]).map(x=>x.text),languages:(pack?.localizations??[]).map(x=>`${x.pageLanguage} · ${x.interfaceLanguageReason}`)},missingAssetNudge:null,messages:mapped,assets,
   capabilities:control?.capabilities??{environment:'unsupported',permission:'unverified',state:'unknown',actions:{}},
   distributionTasks:(raw?.distributionTasks??[]).map(t=>({...t,markets:[...(t.markets??[])]})),
   formArchives:formArchives.map(clone),
   tasks:raw?[{id:'media',channel:'media',enabled:Boolean(control?.controlledEnabled),effectiveEnabled:Boolean(control?.effectiveEnabled),status:control?.status,capabilities:control?.capabilities??{state:'unknown',actions:{}},statusLabel:adapterText(({ready:'running_status',stopped:'stopped'})[control?.capabilities?.state]??control?.capabilities?.state??'unknown'),cadence:'daily',runTime:config.time,dailyLimit:config.dailyDeliveries,markets:config.markets,lastRun:execution?`${status(execution.status)} · ${time(execution.finishedAt||execution.startedAt)}`:adapterText('no_run'),bindingStatus:raw.schedule?.binding?.status??'unbound',marketProgress:runs.map(r=>({country:r.market,state:status(r.marketStatus),desc:r.scope?.join(' · ')??''})),_expanded:false}]:[]};
 }
 function currentProject(){if(changedOwner())clearProject();return mapProject(state.raw);}
 function listProjects(){return state.trusted?(state.raw.products??[]):[];}
 function activeTasks(project=currentProject()){return project.tasks.filter(t=>t.capabilities?.state==='ready'&&t.effectiveEnabled);}
 // Bound both fetch and body decoding, even if an embedded transport ignores abort.
 // Only the winner is allowed to reach the identity checks and publish a snapshot.
 async function readSnapshot(){
  const controller=new AbortController();
  let timer;
  const expiry=new Promise((_,reject)=>{
   timer=setTimeout(()=>{reject(error('READ_TIMEOUT','read_failed'));controller.abort()},readTimeoutMs);
  });
  const request=async()=>{
   const response=await fetcher('/api/channel-state',{cache:'no-store',credentials:'same-origin',signal:controller.signal,headers:{accept:'application/json','x-product-id':productId()}});
   return {response,value:await response.json()};
  };
  try{return await Promise.race([request(),expiry])}finally{clearTimeout(timer)}
 }
 async function refresh({rebase=false}={},token){
  if(changedOwner())clearProject();
  if(state.saving&&token!==readbackToken){
   if(rebase||operations.busy('/api/config'))throw error('ACTION_BUSY','busy');
   return readback();
  }
  if(readPromise&&!rebase)return readPromise;
  const owner=expectedProject(),ownEpoch=epoch,ownSequence=++sequence;
  if(!owner)rejectIdentity('PROJECT_REQUIRED');
  state.loading=token!==readbackToken;
  const work=(async()=>{try{
   const {response,value}=await readSnapshot();assertOwner(owner,ownEpoch);
   if(ownSequence!==sequence)throw error('READ_SUPERSEDED','project_changed');
   if(['PROJECT_MISMATCH','PROJECT_REQUIRED','PRODUCT_REQUIRED'].includes(value?.code))rejectIdentity(value.code);
   if(!response.ok)throw error('READ_FAILED','read_failed');
   if(value?.projectId!==owner||(value.productId??'default')!==productId())rejectIdentity();
   if(!value.config||!Number.isSafeInteger(value.configVersion)||value.configVersion<1||typeof value.csrf!=='string')throw error('READ_INVALID','read_failed');
   if(typeof value.entryInstanceId==='string'&&value.entryInstanceId){entryPageId??=value.entryInstanceId;entrySessionId=value.entryInstanceId;}
   state.raw=value;state.trusted=true;state.readFailed=false;state.lastSuccess=value.snapshotAt;state.error=null;
   if(!baseline||rebase){baseline=clone(value.config);baselineVersion=value.configVersion;}
   if(rebase)state.conflicted=false;
   return currentProject();
  }catch(cause){if(cause===state.error&&identityError(cause))throw cause;assertOwner(owner,ownEpoch);if(ownSequence!==sequence)throw error('READ_SUPERSEDED','project_changed');if(owner===state.currentProjectId&&ownEpoch===epoch&&ownSequence===sequence){state.readFailed=true;state.error=cause?.code?cause:error('READ_FAILED','read_failed');}throw cause?.code?cause:error('READ_FAILED','read_failed');}
  finally{if(ownEpoch===epoch&&ownSequence===sequence){state.loading=false;readPromise=null;}}
  })();readPromise=work;return work;
 }
 async function readEntryUpdate({forWrite=false}={}){
  if(!entryPageId||!entrySessionId)return false;
  const owner=state.currentProjectId,ownEpoch=epoch,product=productId(),raw=state.raw;
  const same=()=>owner===expectedProject()&&owner===state.currentProjectId&&ownEpoch===epoch&&product===productId();
  const response=await fetcher('/__project-entry',{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(3000),headers:{accept:'application/json',...(forWrite?{'x-entry-write':'1'}:{}),...(operation?{'x-entry-operation':operation.id}:{})}});
  const identity=await response.json();
  if(!same()||!response.ok||identity.projectId!==owner||typeof identity.instanceId!=='string'||!identity.instanceId)throw error('READ_FAILED','read_failed');
  if(identity.instanceId!==entrySessionId&&(!state.saving||forWrite)&&!state.loading){
   const sessionResponse=await fetcher('/api/channel-state',{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(3000),headers:{accept:'application/json','x-product-id':product}});
   const session=await sessionResponse.json();
   if(!same()||!sessionResponse.ok||session.projectId!==owner||(session.productId??'default')!==product||session.entryInstanceId!==identity.instanceId||typeof session.csrf!=='string')throw error('READ_FAILED','read_failed');
   if(state.raw===raw){raw.csrf=session.csrf;entrySessionId=session.entryInstanceId;}
  }
  return identity.instanceId!==entryPageId;
 }
 const isBusy=(path,body)=>operations.busy(path,body);
 const canWrite=(path,body)=>Boolean(state.trusted&&!state.readFailed&&!state.loading&&state.raw&&!changedOwner()&&
  (state.raw.productId??'default')===productId()&&(!path||!isBusy(path,body)));
 // Never share a GET started before another POST finished. Serialize only the
 // small snapshots, not the business operations. A failed read does not poison the queue.
 function readback(rebase=false){
  const owner=state.currentProjectId,ownEpoch=epoch;
  const work=readbackTail.then(()=>{
   assertOwner(owner,ownEpoch);
   return refresh({rebase},readbackToken);
  });
  readbackTail=work.catch(()=>{});
  return work;
 }
 // 只用同项目可信回读归因；执行指纹只关联已保存记录，不证明是本次请求创建。
 function scheduleContext(raw){
  const control=raw?.runControl,definition=raw?.schedule?.definition;
  if(typeof control?.run?.id!=='string'||!Number.isSafeInteger(control.run.generation)||typeof control.budget?.day!=='string'||!definition||control.executionOwned!==true)return null;
  return {runId:control.run.id,generation:control.run.generation,day:control.budget.day,key:JSON.stringify(definition),configVersion:raw.configVersion,execution:raw.schedule.execution?clone(raw.schedule.execution):null};
 }
 function scheduleFailure(failure,context,fresh,{requestSettled=false}={}){
  const current=fresh?scheduleContext(state.raw):null;
  const uncertain=()=>error(failure.code,'schedule_request_unconfirmed',{readbackFailed:!fresh});
  if(!context||!current||['runId','generation','day','key','configVersion'].some(key=>context[key]!==current[key]))return uncertain();
  const execution=state.raw.schedule.execution;
  if(execution?.day===context.day&&execution.key===context.key&&execution.generation===context.generation){
   if(typeof execution.startedAt!=='string'||!Number.isFinite(new Date(execution.startedAt).getTime()))return uncertain();
   const before=context.execution;
   const existing=Boolean(before&&['day','key','generation','startedAt'].every(key=>before[key]===execution[key]));
   const key=execution.status==='completed'?'schedule_execution_completed':['started','unknown'].includes(execution.status)?'schedule_execution_recorded':null;
   return key?error(failure.code,key,{executionStatus:execution.status,executionRelation:existing?'existing':'observed'}):uncertain();
  }
  // 同一计划原有执行消失或被替换，不能据此证明本次尚未开始。
  const before=context.execution;
  if(before?.day===context.day&&before.key===context.key&&before.generation===context.generation)return uncertain();
  // 相同运行、配置与日期的最新回读没有本次计划执行，才保留尚未开始的失败指引。
  return requestSettled?failure:uncertain();
 }
 async function reconcileFailure(failure,path,context,{readbackAttempted=false,requestSettled=false}={}){
  let fresh=false;
  if(!readbackAttempted){try{await readback();fresh=true;}catch(cause){if(identityError(cause))throw cause;failure.readbackFailed=true;}}
  return path==='/api/schedule/tick'?scheduleFailure(failure,context,fresh,{requestSettled}):failure;
 }
 async function mutate(path,body,{config=false,accept,file=false}={}){
  if(changedOwner()){clearProject();throw error('PROJECT_CHANGED','project_changed');}
  if(!canWrite())throw error('READ_REQUIRED','read_failed');
  if(config&&state.conflicted)throw error('CONFIG_CONFLICT','conflict');
  const release=operations.acquire(path,body);
  if(!release)throw error('ACTION_BUSY','busy');
  const product=selectedProduct;
  const owner=state.currentProjectId,ownEpoch=epoch,actionContext=path==='/api/schedule/tick'?scheduleContext(state.raw):null;state.saving=true;
  const finish=beginEntryOperation();
  try{
   let response,result;
   if(entrySessionId)await readEntryUpdate({forWrite:true});assertOwner(owner,ownEpoch);
   const csrf=state.raw.csrf;
   try{response=await fetcher(path,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'content-type':file?body.type:'application/json','x-csrf-token':csrf,'x-product-id':product,accept:'application/json',...(file?{'x-file-name':encodeURIComponent(body.name)}:{})},body:file?body:JSON.stringify(body)});result=await response.json();}catch{assertOwner(owner,ownEpoch);const failure=error('REQUEST_FAILED',['/api/mail/send','/api/mail/authorize'].includes(path)?'mail_check':'temporary_failure');throw await reconcileFailure(failure,path,actionContext);}
   assertOwner(owner,ownEpoch);
   if(['PROJECT_MISMATCH','PROJECT_REQUIRED','PRODUCT_REQUIRED'].includes(result?.code))rejectIdentity(result.code);
   if(response.ok&&((result?.projectId!==undefined&&result.projectId!==owner)||(result?.productId!==undefined&&result.productId!==product)))rejectIdentity();
   if(!response.ok){
    if(result.code==='PRODUCT_CONFLICT'||(config&&result.code==='CONFIG_CONFLICT'))state.conflicted=true;
    const failure=error(result.code??'ACTION_FAILED',errorKeys[result.code]??(path.startsWith('/api/gmail/')?'gmail_reconnect':['/api/mail/send','/api/mail/authorize'].includes(path)?'mail_check':'failed'),{fields:result.code==='CONFIG_INVALID'&&result.errors?Object.keys(result.errors).filter(k=>k==='timezone'):[]});
    throw await reconcileFailure(failure,path,actionContext,{requestSettled:true});
   }
   try{await readback(config);}catch(cause){if(identityError(cause))throw cause;assertOwner(owner,ownEpoch);throw await reconcileFailure(error('READBACK_FAILED','readback_failed'),path,actionContext,{readbackAttempted:true});}
   assertOwner(owner,ownEpoch);
   if(path==='/api/products/update'){
    const saved=currentProject().metadata;
    if(!saved||saved.id!==result.product?.id||saved.version!==body.expectedVersion+1||
       ['name','siteUrl','domain','audience','signature'].some(key=>saved[key]!==result.product[key])){
     state.conflicted=true;
     throw error('PRODUCT_CONFLICT','conflict');
    }
   }
   if(config&&(state.raw.configVersion!==result.configVersion||JSON.stringify(state.raw.config)!==JSON.stringify(result.config))){state.conflicted=true;throw error('CONFIG_CONFLICT','conflict');}
   if(accept&&!accept(result,state.raw)){
    if(path==='/api/schedule/tick'){
     if(result.triggered===false&&['not_due','already_processed','run_blocked','auth_required','config_required','reopen_required','recovering','other_instance'].includes(result.reason))throw error('ACTION_UNCONFIRMED',result.reason);
     throw scheduleFailure(error('ACTION_UNCONFIRMED','schedule_request_unconfirmed'),actionContext,true);
    }
    if(path.startsWith('/api/library/')||path.startsWith('/api/mail/')||path.startsWith('/api/tasks/')||path.startsWith('/api/forms/'))throw error('ACTION_UNCONFIRMED','readback_failed');
    throw error('ACTION_UNCONFIRMED',path==='/api/run-control/recover'?'recovering':'schedule_unknown');
   }
   return result;
  }finally{release();finish?.();if(owner===state.currentProjectId&&ownEpoch===epoch)state.saving=operations.size>0;}
 }
 const requireMessage=id=>{const m=currentProject().messages.find(x=>x.id===id);if(!m)throw error('ACTION_BINDING','no_binding');return m;};
 const phase2=async()=>{throw error('PHASE2_UNAVAILABLE','phase2');};
 function setView(view){
  const next=VALID_VIEWS.includes(view)?view:'inbox';
  if(next==='inbox'&&state.currentView!=='inbox'&&state.inboxFilter==='system'){
   const hasReceipts=currentProject().messages.some(m=>m.category==='system'&&(state.channelFilter==='all'||m.channel===state.channelFilter));
   if(!hasReceipts)state.inboxFilter='replies';
  }
  state.currentView=next;
  try{navHistory?.replaceState(null,'','#'+state.currentView);}catch{}
  persistUiState();
 }
 function setLanguage(code){setLang(code);persistUiState();}
 function setInboxFilter(value){state.inboxFilter=VALID_FILTERS.includes(value)?value:'replies';persistUiState();}
 function setChannelFilter(value){state.channelFilter=['all',...CHANNEL_DEFS.map(c=>c.id)].includes(value)?value:'all';persistUiState();}
 function setAssetFilter(value){state.assetFilter=value;persistUiState();}
 function selectMessage(id){state.selectedMessageId=id;}
 function selectProject(id){if(!listProjects().some(p=>p.id===id))throw error('PROJECT_REQUIRED','project_required');const url=new URL(loc.href);url.searchParams.set('productId',id);loc.href=url.href;}
 async function saveProjectSettings(patch){
  if(!baseline)throw error('READ_REQUIRED','read_failed');
  if(Object.keys(patch).some(k=>!['timezone','confirmed','dailyDeliveries','dailyCalls','runCalls','searchRequests','searchSeconds'].includes(k)))throw error('PHASE2_UNAVAILABLE','phase2');
  if(state.raw?.runControl?.controlledEnabled||state.raw?.runControl?.effectiveEnabled)throw error('CONFIG_RUNNING','running');
  const config={...clone(baseline),...patch};
  return mutate('/api/config',{config,expectedVersion:baselineVersion},{config:true});
 }
 async function toggleTask(id,enabled){
  if(id==='media'){await mutate('/api/run-control/'+(enabled?'enable':'stop'),{});return {ok:true,task:currentProject().tasks[0]};}
  const existing=(state.raw?.distributionTasks??[]).find(t=>t.id===id);
  if(!existing)throw error('TASK_NOT_FOUND','state_conflict');
  const result=await mutate('/api/tasks/toggle',{id:existing.id,enabled:Boolean(enabled),expectedVersion:existing.version},{accept:(r,s)=>Boolean(r.task?.id)&&(s.distributionTasks??[]).some(t=>t.id===r.task.id&&t.version===r.task.version&&t.enabled===Boolean(enabled))});
  return {ok:true,task:result.task};
 }
 async function createTask(body){
  return mutate('/api/tasks/create',body,{accept:(r,s)=>Boolean(r.task?.id)&&(s.distributionTasks??[]).some(t=>t.id===r.task.id)});
 }
 async function updateTask(body){
  return mutate('/api/tasks/update',body,{accept:(r,s)=>Boolean(r.task?.id)&&(s.distributionTasks??[]).some(t=>t.id===r.task.id&&t.version===r.task.version)});
 }
 async function deleteTask(target){
  const payload=typeof target==='string'?{id:target,expectedVersion:(state.raw?.distributionTasks??[]).find(t=>t.id===target)?.version}:target;
  if(!payload?.id||!Number.isSafeInteger(payload.expectedVersion))throw error('TASK_INVALID','task_invalid');
  return mutate('/api/tasks/delete',{id:payload.id,expectedVersion:payload.expectedVersion},{accept:(r,s)=>!(s.distributionTasks??[]).some(t=>t.id===r.id)});
 }
 async function markManualSubmitted(target,details={}){
  const messageId=typeof target==='string'?target:target?.messageId;
  const receiptUrl=(typeof target==='object'&&target&&typeof target!=='string'?target.receiptUrl:details?.receiptUrl)??'';
  const notes=(typeof target==='object'&&target&&typeof target!=='string'?target.notes:details?.notes)??'';
  const message=requireMessage(messageId);
  if(message.actionType==='manual_form'&&message.intentId){
   return mutate('/api/forms/archive',{targetKind:'intent',targetId:message.intentId,channel:message.channel||'media',receiptUrl,notes},{accept:(r,s)=>Boolean(r.archive?.id)&&(s.formArchives??[]).some(a=>a.id===r.archive.id)});
  }
  if(message.outreachKind==='form'&&message.outreachCandidateId){
   const candidate=(state.raw?.live?.candidates??[]).find(c=>c.id===message.outreachCandidateId);
   if(!candidate)throw error('ACTION_BINDING','no_binding');
   return mutate('/api/forms/archive',{targetKind:'candidate',targetId:candidate.id,expectedVersion:candidate.version,channel:message.channel||'directories',receiptUrl,notes},{accept:(r,s)=>Boolean(r.archive?.id)&&(s.formArchives??[]).some(a=>a.id===r.archive.id)});
  }
  throw error('ACTION_BINDING','no_binding');
 }
 async function recoverTask(id){if(id!=='media')return phase2();return mutate('/api/run-control/recover',{}, {accept:(_r,s)=>s.runControl?.capabilities?.state==='ready'&&s.runControl?.effectiveEnabled===true});}
 async function reopenTask(id){return toggleTask(id,true);}
 async function dryRunTask(id){if(id!=='media')return phase2();return mutate('/api/schedule/tick',{}, {accept:r=>r.triggered===true});}
 async function bindSchedule(){return mutate('/api/schedule/bind',{}, {accept:(r,s)=>r.status==='bound'&&s.schedule?.binding?.status==='bound'});}
 async function markAssetsReady(id){const m=requireMessage(id);if(!m.draftId)throw error('ACTION_BINDING','no_binding');return mutate('/api/local-writing/restore-materials',{draftId:m.draftId});}
 async function skipMessage(id){const m=requireMessage(id);if(!m.roundId||!m.editorialId)throw error('ACTION_BINDING','no_binding');return mutate('/api/editorial-ledger/disposition',{roundId:m.roundId,editorialId:m.editorialId,status:'temporary_skip'});}
 async function openExternalUrl(url){
  const href=safeUrl(url);
  if(!href)throw error('EXTERNAL_URL_INVALID','site_invalid');
  if(!state.raw?.csrf)throw error('READ_REQUIRED','read_failed');
  const response=await fetcher('/api/open-external',{
   method:'POST',credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(6000),
   headers:{'content-type':'application/json','x-csrf-token':state.raw.csrf,'x-product-id':productId(),accept:'application/json'},
   body:JSON.stringify({url:href})
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw error(result.code??'BROWSER_UNAVAILABLE',errorKeys[result.code]??'gmail_browser');
  return result;
 }
 async function copyFormField(id,key){
  const message=requireMessage(id),field=message.formFields?.find(f=>f.key===key);
  if(!canWrite()||message.actionType!=='manual_form'||!field)throw error('ACTION_BINDING','failed');
  try{await clipboard.writeText(field.value);}catch{throw error('COPY_FAILED','failed');}
 }
 async function downloadAttachment(id,assetId){
  const m=requireMessage(id),a=m.attachments?.find(a=>a.id===assetId);
  if(!canWrite()||m.actionType!=='manual_form'||!m.intentId||!a?.downloadAvailable)throw error('ACTION_BINDING','failed');
  const owner=state.currentProjectId,ownEpoch=epoch;state.reading++;
  try{
   const response=await fetcher('/api/submission/asset?'+new URLSearchParams({intentId:m.intentId,assetId}),{method:'GET',credentials:'same-origin',cache:'no-store',headers:{'x-csrf-token':state.raw.csrf,'x-product-id':productId()}});
   assertOwner(owner,ownEpoch);
   if(!response.ok||!['image/png','image/jpeg','image/webp','image/gif','image/avif'].includes(response.headers.get('content-type')))throw error('DOWNLOAD_FAILED','failed');
   const blob=await response.blob();assertOwner(owner,ownEpoch);
   const extension={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif','image/avif':'avif'}[blob.type];
   if(!extension||blob.size>5242880)throw error('DOWNLOAD_FAILED','failed');
   await saveBlob(blob,'domore-asset.'+extension);
  }catch{throw error('DOWNLOAD_FAILED','failed');}finally{state.reading--;}
 }
 async function libraryRead(kind,id){
  if(!canWrite())throw error('READ_REQUIRED','read_failed');
  const epochAtStart=epoch,owner=state.currentProjectId,product=productId();state.reading++;
  try{
  const response=await fetcher('/api/library/'+kind+'/'+encodeURIComponent(id),{cache:'no-store',credentials:'same-origin',headers:{'x-product-id':product,'x-csrf-token':state.raw.csrf}});
  if(!response.ok)throw error('READ_FAILED','read_failed');
  const value=kind==='file'?await response.blob():(await response.json()).site;
  assertOwner(owner,epochAtStart);
  if(productId()!==product)rejectIdentity();
  return value;
  }finally{state.reading--;}
 }
 function addAsset(file){
  if(!file?.size||file.size>20*1024*1024)return Promise.reject(error('ASSET_INVALID','asset_failed'));
  return mutate('/api/library/upload',file,{file:true,accept:(r,s)=>s.library.assets.some(a=>a.id===r.id)});
 }
 async function configureGmail(file){
  if(!file||file.size>16384)throw error('CLIENT_INVALID','gmail_client');
  const owner=state.currentProjectId,ownEpoch=epoch;
  let data;
  try{data=JSON.parse(await file.text());}catch{throw error('CLIENT_INVALID','gmail_client');}
  assertOwner(owner,ownEpoch);
  if(!data?.installed)throw error('CLIENT_INVALID','gmail_client');
  return mutate('/api/gmail/configure',data);
 }
 // A service restart rotates the token. Keep form data and mutation baselines intact.
 let progressRecovery=null;
 async function readProgress(path){
  const owner=state.currentProjectId,ownEpoch=epoch,product=productId();
  const check=()=>{
   assertOwner(owner,ownEpoch);
   if(!state.trusted||!state.raw||(state.raw.productId??'default')!==product||state.raw.projectId!==owner)
    throw error('READ_FAILED','read_failed');
  };
  const get=async(url,headers)=>{
   const response=await fetcher(url,{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(4000),
    headers:{'x-product-id':product,accept:'application/json',...headers}});
   const value=await response.json();
   check();
   return {response,value};
  };
  check();
  for(let attempt=0;attempt<2;attempt++){
   const token=state.raw.csrf;
   const {response,value}=await get(path,{'x-csrf-token':token});
   if(response.ok&&value?.projectId===owner&&value.productId===product)return value;
   if(attempt||response.status!==403||value?.code!=='CSRF_DENIED')break;
   if(state.raw.csrf!==token)continue;
   if(progressRecovery?.epoch!==ownEpoch||progressRecovery.token!==token){
    const renewal={epoch:ownEpoch,token};
    renewal.promise=get('/api/channel-state',{}).then(({response,value})=>{
     check();
     if(!response.ok||value?.projectId!==owner||value.productId!==product||!value.csrf||typeof value.csrf!=='string')
      throw error('READ_FAILED','read_failed');
     if(state.raw.csrf===token)state.raw.csrf=value.csrf;
    }).finally(()=>{if(progressRecovery===renewal)progressRecovery=null});
    progressRecovery=renewal;
   }
   await progressRecovery.promise;
   check();
   if(state.raw.csrf===token)break;
  }
  throw error('READ_FAILED','read_failed');
 }
 const liveProgress=()=>readProgress('/api/live/progress');
 const readTranslation=body=>readProgress('/api/mail/translation?'+new URLSearchParams(body));
 const libraryProgress=()=>readProgress('/api/workbench/progress');
 async function liveAction(action,body,onProgress){
  let timer,done=false;
  const owner=state.currentProjectId,ownEpoch=epoch;
  const poll=async()=>{
   try{
    const {lastRun}=await liveProgress();
    if(!done&&lastRun?.mode&&lastRun.id!==state.raw?.live?.lastRun?.id)onProgress(lastRun);
   }catch{} // The final authenticated mutation readback remains authoritative.
   if(!done&&owner===state.currentProjectId&&ownEpoch===epoch)timer=setTimeout(poll,1200);
  };
  if(action==='search'&&body.mode&&onProgress)timer=setTimeout(poll,300);
  try{return await mutate('/api/live/'+action,body,{accept:(r,s)=>!body.mode||action!=='search'||Boolean(r.live?.lastRun?.id&&r.live.lastRun.id===s.live?.lastRun?.id)})}
  finally{done=true;clearTimeout(timer)}
 }
 const libraryBase=()=>({expectedVersion:state.raw.product.version,sourceVersion:state.raw.library.site?.version,revision:state.raw.library.revision});
 async function syncWebsite(){return mutate('/api/materials/import',{parentVersion:state.raw?.materials?.version??null});}
 return {state,text:adapterText,errorText:adapterErrorText,refresh,readEntryUpdate,beginEntryOperation,entryUpdatesAvailable:()=>Boolean(entryPageId&&entrySessionId),reloadBaseline:()=>refresh({rebase:true}),canWrite,isBusy,restoreUiState,persistUiState,currentProject,listProjects,activeTasks,selectProject,setView,setLanguage,setInboxFilter,setChannelFilter,setAssetFilter,selectMessage,saveProjectSettings,syncWebsite,toggleTask,recoverTask,reopenTask,dryRunTask,bindSchedule,markAssetsReady,skipMessage,copyFormField,downloadAttachment,openExternalUrl,createProject:body=>mutate('/api/products/create',body),updateProduct:body=>mutate('/api/products/update',body),updateAutomation:body=>mutate('/api/automation',body,{accept:(r,s)=>s.automation?.version===r.automation?.version}),liveAction,liveProgress,libraryProgress,readTranslation,createTask,updateTask,deleteTask,markManualSubmitted,addAsset,libraryRead,configureGmail,
  manageAssets:(items,changes)=>mutate('/api/library/manage',{items,changes},{accept:(_,s)=>items.every(item=>{
   const snapshot=item.snapshotVersion!==null;
   if(snapshot&&s.materials?.version!==item.snapshotVersion)return false;
   const asset=snapshot?s.snapshotAssetPreferences?.[item.id]:s.library.assets.find(a=>a.id===item.id);
   if(changes.remove)return snapshot?s.removedSnapshotAssets?.includes(item.id):!asset;
   return asset&&asset.revision===item.revision+1&&Object.entries(changes).every(([key,value])=>asset[key]===value);
  })}),
  deleteSnapshotAsset:(id,version)=>mutate('/api/library/remove-snapshot',{id,version},{accept:(_,s)=>s.materials?.version===version&&s.removedSnapshotAssets?.includes(id)}),
  deleteAsset:id=>mutate('/api/library/remove',{id},{accept:(_,s)=>!s.library.assets.some(a=>a.id===id)}),
  syncLibrary:(language=getLang())=>mutate('/api/library/sync',{expectedVersion:currentProject().metadata.version,language:profileLanguage(language),revision:currentProject().library?.revision??0},{accept:(r,s)=>Boolean(r.id)&&s.library.draft?.id===r.id}),
  collectWebsite:()=>mutate('/api/library/collect',{expectedVersion:currentProject().metadata.version},{accept:(r,s)=>Boolean(s.library.site)&&r.version===s.library.site.version}),
  generateLibrary:(language=getLang())=>mutate('/api/library/generate',{...libraryBase(),language:profileLanguage(language)},{accept:(r,s)=>s.library.draft?.id===r.id}),
  saveLibrary:(content,approve,base)=>mutate('/api/library/review',{...base,content,approve},{accept:(r,s)=>s.library[approve?'approved':'draft']?.id===r.id}),
  monitorLibrary:enabled=>mutate('/api/library/monitor',{enabled,expectedVersion:state.raw.product.version},{accept:(_,s)=>s.library.monitor.enabled===enabled}),
  importMedia:id=>mutate('/api/library/import-media',{id,expectedVersion:state.raw.product.version,sourceVersion:state.raw.library.site.version},{accept:(r,s)=>s.library.assets.some(a=>a.id===r.id)}),
  gmailAction:action=>mutate('/api/gmail/'+action,{}),mailAction:(action,body={})=>mutate('/api/mail/'+action,body,{accept:(result,raw)=>{
   const outreach=raw.mail?.outreach;
   const campaign=outreach?.campaign;
   if(action==='preferences')return campaign?.preferences.version===body.version+1&&Object.keys(body).every(k=>k==='version'||campaign.preferences[k]===body[k]);
   if(action==='campaign')return campaign?.batch?.id===result.id;
   if(action==='translate')return campaign?.tasks.some(t=>t.id===result.id)||Boolean(campaign?.translations.some(t=>t.candidateId===body.candidateId&&t.version===body.version));
   if(action==='recheck-draft')return outreach?.drafts.some(d=>d.candidateId===body.candidateId&&d.version===body.draftVersion+1&&!d.stale);
   if(action==='authorize')return result.ids?.length===body.items.length&&result.ids.every((id,i)=>outreach?.jobs.some(j=>j.id===id&&j.candidateId===body.items[i].candidateId&&j.version===body.items[i].version));
   if(action==='revoke')return outreach?.jobs.some(j=>j.id===body.id&&j.status==='cancelled');
   if(action==='outcome')return outreach?.outcomes.some(o=>o.candidateId===body.candidateId&&o.version===body.expectedVersion+1&&o.status===body.status);
   if(['prepare','edit-draft'].includes(action))return outreach?.drafts.some(d=>d.candidateId===body.candidateId&&d.version===body.draftVersion+1&&!d.stale&&
    (action==='prepare'||d.to===body.to&&d.subject===body.subject.trim()&&d.text===body.text));
   return true;
  }}),getConfigBaseline:()=>baseline?{config:clone(baseline),version:baselineVersion}:null};
}

function browserSaveBlob(blob,filename){const url=URL.createObjectURL(blob),a=document.createElement('a');try{a.href=url;a.download=filename;document.body.append(a);a.click();}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}}
