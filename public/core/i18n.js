import * as translations from './locales.js';
import {taskLocales} from './task-locales.js';
import {assetLocales} from './asset-locales.js';
import {phrases} from './phrases.js';
// Strictly translates native workbench chrome while keeping external editor replies
// and target-language pitch drafts / form values in their original language.

export const I18N = {
  'zh-CN': {
    page_title: '渠道运营工作台预览',
    nav_inbox: '收件与待办', nav_tasks: '分发任务', nav_assets: '产品与素材', nav_settings: '设置',
    tab_replies: '回复与通知', tab_pending: '待我处理', tab_sent: '已提交', tab_system: '运行记录',
    ch_all: '全部渠道', ch_media: '媒体与专栏', ch_directories: '目录与导航站', ch_appstores: '应用商店与软件站',
    ch_media_desc: '按项目所属领域寻找垂类媒体、行业期刊、博客与编辑通讯',
    ch_directories_desc: '按领域匹配产品收录站、工具导航与行业推荐目录（表单填写包）',
    ch_appstores_desc: '软件下载目录、应用市场页面与版本资料持续维护',
    m_DE: '德国', m_GB: '英国', m_US: '美国', m_FR: '法国', m_JP: '日本', m_GLOBAL: '全球',
    cad_daily: '每天', cad_weekdays: '每个工作日', cad_mwf: '每周一、三、五',
    tasks_title: '分发任务', tasks_new:'设置每日发现', tasks_add_more:'其他渠道（尚未接入）',
    btn_sync_now: '立即同步官网', btn_go_create_task: '前往创建定时任务 →',
    assets_facts_title: '产品资料', btn_version_history: '历史版本', btn_sync_site: '采集并整理',
    assets_media_title: '图片与视频资产', assets_media_sub:'单个文件最大 20 MB，可在确认发信时选择附件。',
    btn_upload_media:'上传图片或视频', btn_upload_now: '立即上传',
    asset_all: '全部', asset_screenshot:'图片', asset_video: '演示视频', asset_brand: 'Logo 与封面',
    settings_title: '设置', settings_sub:'修改当前产品资料、界面语言和运行时区。',
    sec_project: '推广项目', lbl_proj_name: '项目名称', desc_proj_name: '用于工作台内区分不同推广产品',
    lbl_domain:'所属领域', lbl_audience:'目标受众', desc_audience:'预填到新的投稿草稿中', desc_domain:'首次发现渠道时用作默认搜索词',
    lbl_site: '官网地址', desc_site:'新草稿中的产品链接，请填写完整网址',
    lbl_signature: '发信署名', desc_signature: '对外邮件显示名与正文落款',
    sec_mailbox: '邮箱与发信', lbl_mailbox: '当前发信邮箱', desc_mailbox: '未连接真实邮箱；运行能力以当前环境状态为准，正式发送关闭', btn_connect_mail:'连接 Gmail',
    sec_locale: '语言与时区', lbl_language: '界面语言', desc_language: '切换工作台显示语言（不影响各目标市场按当地语言写信）',
    lbl_timezone: '默认运行时区', desc_timezone: '用于计算每日额度归属与定时任务触发时间',
    tz_shanghai: '上海（中国标准时间）', tz_berlin: '柏林（中欧时间）', tz_london: '伦敦（格林威治时间）', tz_ny: '纽约（美国东部时间）', tz_tokyo: '东京（日本标准时间）',
    save_unsaved: '有未保存的更改', btn_discard: '放弃', btn_save_changes: '保存更改',
    menu_sub: '{on} 个定时任务运行中 · {replies} 封回复', menu_new_project:'+ 新增产品',
    empty_stage_h: '暂无渠道产出记录',
    empty_stage_nosync: '请先在「产品与素材」同步官网产品资料，再前往「分发任务」创建并开启定时任务。',
    empty_stage_notask: '产品资料已就绪。前往「分发任务」为想运营的渠道创建定时任务，跑出的回信与待办会自动汇总到这里。',
    empty_stage_idle: '已创建的定时任务尚未产生记录。你可以在「分发任务」开启任务开关，或先点一次「模拟试跑」查看效果。',
    empty_btn_sync: '去同步官网资料 →', empty_btn_tasks: '前往「分发任务」 →',
    empty_select: '选择左侧一条记录查看详情。', empty_pending: '当前筛选下暂无待处理事项。', empty_category: '当前分类暂无记录。',
    open_mailbox: '在邮箱中打开回复 ↗', view_mail_log: '查看邮件记录 ↗', view_assets: '查看素材库 →',
    orig_email: '编辑原邮件', detail_record: '详细记录', toggle_pitch: '查看此前发出的投稿内容',
    mark_submitted: '标记已提交', open_submit_page: '打开提交页面 ↗', why_manual: '为什么需要人工提交',
    form_kit: '表单快速填写包', form_kit_sub: '已按该平台要求从官网资料生成', copy: '复制', copied: '已复制 ✓',
    matched_assets: '配套图片与附件', matched_assets_sub: '直接从「产品与素材」匹配', open_assets: '打开素材库',
    manual_meta: '需登录与人机验证', manual_foot_note: '提交完成后点击顶部「标记已提交」，系统将归档并不再重复提交。',
    btn_skip: '暂不提交，跳过这家', btn_skip_media: '暂不投递，跳过这家',
    why_worth: '为什么值得投递', req_list: '投递材料清单', req_ready_prog: '已就绪 {done} / {total}',
    btn_ready_send: '确认就绪，恢复投递', btn_need_more: '补齐剩余 {n} 项后可投递',
    btn_pick_lib: '从素材库选', btn_repick: '重选', btn_upload_direct: '直接上传', btn_upload_new: '上传新图', btn_replace_img: '更换图片',
    btn_fill_note: '填写补充', btn_edit: '修改', preview_draft: '预览已生成的投稿草稿',
    assets_reuse_note:'上传到当前产品，发送时手动选择。',
    task_running: '运行中 · 下次 {cadence} {time}', task_paused: '已暂停', task_dry_run: '检查当前计划', task_config: '配置',
    task_cap: '每次最多 {n} 家', task_recent: '最近：{text}', task_prog_show: '搜寻进度 ▾', task_prog_hide: '收起搜寻进度 ▴', task_view_out: '查看产出 →',
    task_empty_h: '尚未创建任何定时任务', task_empty_p: '每个推广渠道由一条独立的定时任务驱动。你可以只为你想维护的渠道创建定时任务，创建后默认关闭，核对无误再打开开关开始按节奏执行。',
    task_create_first: '+ 创建首个定时任务',
    task_prereq:'可导入 DoMore 官网快照。公开渠道发现无需导入。',
    assets_next_nosync: '第 1 步：请先同步官网资料导入产品事实，完成后再前往「分发任务」创建定时任务。',
    assets_next_ready: '官网资料已同步 ✓ 下一步：前往「分发任务」为想运营的渠道创建并开启定时任务。',
    facts_col1: '产品定位与核心功能', facts_col2: '写信可引用场景', facts_col3: '已收录官网页面',
    sync_meta: '同步自 {url} · 上次同步于 {time}',
    missing_items: '缺 {n} 项材料', missing_ready: '材料已齐备，可立即投递', manual_form_status: '需人工网页提交',
    need_items_meta: '还差 {n} 项材料', all_ready_meta: '材料已齐备',
    cancel: '取消', save: '保存', create_project: '创建项目', delete_task: '删除定时任务',
    modal_task_new: '创建定时任务', modal_task_edit: '配置定时任务 · {ch}',
    modal_ch_type: '渠道类型', modal_cadence: '触发频率', modal_time: '触发时间（按项目时区）', modal_limit: '每次最多处理（家 / 个）',
    modal_markets: '目标市场（按当地语言现搜现投）', modal_task_tip: '新任务默认关闭，开启后才会按计划执行。',
    modal_task_save: '保存配置', modal_task_create: '创建定时任务',
    modal_upload_title: '上传图片或视频素材', modal_dropzone: '点击选择本地图片或视频文件（预览模式支持实时预览缩略图）',
    modal_asset_name: '素材名称', modal_asset_cat: '分类', modal_asset_purpose: '用途说明（供写信和表单匹配）',
    modal_upload_add: '添加到素材库', modal_upload_link: '上传并关联到该媒体',
    modal_edit_asset: '编辑素材用途', modal_delete_asset: '删除素材', modal_specs: '文件规格：{specs}',
    modal_new_proj: '新建推广项目', modal_proj_domain: '所属领域与受众（决定垂类渠道方向）',
    modal_mark_title: '记录已提交：{media}', modal_mark_url: '收录页面或提交回执链接（选填）', modal_mark_note: '备注（选填）', modal_mark_confirm: '确认归档到已提交',
    modal_pick_title: '从素材库选择：{title}', modal_pick_confirm: '关联所选素材',
    modal_note_field: '补充内容', modal_note_save: '保存补充',
    modal_ver_title: '官网资料同步历史',
    save_pending_prefix: '待保存：', save_more: ' 等 {n} 项', diff_name: '项目名已修改', diff_domain: '所属领域已修改', diff_site: '官网地址已修改', diff_sig: '发信署名已修改', diff_tz: '默认时区已修改',
    toast_lang: '已将工作台语言切换为简体中文',
    toast_saved: '项目配置已保存，现有定时任务保持当前开关状态',
    toast_discarded: '已放弃未保存更改',
    toast_synced: '已同步最新官网产品资料',
    toast_stop_first: '运行中的定时任务请先关闭开关，再修改配置'
  },
  en: {
    page_title: 'Channel Distribution Workbench',
    nav_inbox: 'Inbox & Tasks', nav_tasks: 'Distribution', nav_assets: 'Product & Assets', nav_settings: 'Settings',
    tab_replies: 'Replies & Updates', tab_pending: 'Needs Action', tab_sent: 'Submitted', tab_system: 'Activity',
    ch_all: 'All Channels', ch_media: 'Media & Columns', ch_directories: 'Directories & Listings', ch_appstores: 'App Stores & Software',
    ch_media_desc: 'Discover vertical media, trade journals, blogs, and editorial newsletters by domain',
    ch_directories_desc: 'Match product directories and curated listings with copy-paste submission kits',
    ch_appstores_desc: 'Maintain software download catalogs, app marketplaces, and release listings',
    m_DE: 'Germany', m_GB: 'UK', m_US: 'US', m_FR: 'France', m_JP: 'Japan', m_GLOBAL: 'Global',
    cad_daily: 'Daily', cad_weekdays: 'Weekdays', cad_mwf: 'Mon / Wed / Fri',
    tasks_title: 'Distribution Schedules', tasks_new:'Set up daily discovery', tasks_add_more:'Other channels (unavailable)',
    btn_sync_now: 'Sync Website Now', btn_go_create_task: 'Create First Schedule →',
    assets_facts_title: 'Product Facts', btn_version_history: 'Version History', btn_sync_site: 'Capture and organize',
    assets_media_title: 'Media & Visual Assets', assets_media_sub:'Up to 20 MB per file. Select attachments before sending.',
    btn_upload_media:'Upload image or video', btn_upload_now: 'Upload Now',
    asset_all: 'All', asset_screenshot:'Images', asset_video: 'Demo Videos', asset_brand: 'Logos & Covers',
    settings_title: 'Settings', settings_sub:'Edit this product, display language and time zone.',
    sec_project: 'Project', lbl_proj_name: 'Project Name', desc_proj_name: 'Identifies this product inside the workbench',
    lbl_domain:'Category', lbl_audience:'Target audience', desc_audience:'Included in new outreach drafts', desc_domain:'Default search terms for the first search',
    lbl_site: 'Official Website', desc_site:'Full product URL for new drafts',
    lbl_signature: 'Email Signature', desc_signature: 'Sender display name and closing signature',
    sec_mailbox: 'Mailbox & Delivery', lbl_mailbox: 'Connected Mailbox', desc_mailbox: 'No live mailbox connected. Run availability depends on the current environment; live sending is off.', btn_connect_mail:'Connect Gmail',
    sec_locale: 'Language & Timezone', lbl_language: 'Interface Language', desc_language: 'Display language for this workbench (target markets still receive native-language outreach)',
    lbl_timezone: 'Default Timezone', desc_timezone: 'Used for daily quota boundaries and scheduled triggers',
    tz_shanghai: 'Shanghai (CST)', tz_berlin: 'Berlin (CET)', tz_london: 'London (GMT)', tz_ny: 'New York (EST)', tz_tokyo: 'Tokyo (JST)',
    save_unsaved: 'Unsaved changes', btn_discard: 'Discard', btn_save_changes: 'Save Changes',
    menu_sub: '{on} schedule(s) active · {replies} replies', menu_new_project:'+ Add product',
    empty_stage_h: 'No channel activity yet',
    empty_stage_nosync: 'Sync your official website under Product & Assets first, then create and enable a schedule.',
    empty_stage_notask: 'Product facts are ready. Create a schedule under Schedules—replies and action items will appear here.',
    empty_stage_idle: 'Your schedule has not run yet. Toggle it on or run a dry run under Schedules.',
    empty_btn_sync: 'Sync Official Site →', empty_btn_tasks: 'Go to Schedules →',
    empty_select: 'Select an item on the left to view details.', empty_pending: 'No pending action items under this filter.', empty_category: 'No records in this category.',
    open_mailbox: 'Reply in Mailbox ↗', view_mail_log: 'View Email Thread ↗', view_assets: 'Open Asset Library →',
    orig_email: 'Original Email', detail_record: 'Activity Log', toggle_pitch: 'View original pitch sent',
    mark_submitted: 'Mark Submitted', open_submit_page: 'Open Submission Form ↗', why_manual: 'Why Manual Submission Is Needed',
    form_kit: 'Quick Form Copy-Paste Kit', form_kit_sub: 'Prepared from synced official website facts', copy: 'Copy', copied: 'Copied ✓',
    matched_assets: 'Matched Images & Attachments', matched_assets_sub: 'Auto-matched from Product & Assets', open_assets: 'Open Library',
    manual_meta: 'Login & CAPTCHA required', manual_foot_note: 'Click "Mark Submitted" after submitting so this listing is archived and never duplicated.',
    btn_skip: 'Skip for now', btn_skip_media: 'Skip this outlet',
    why_worth: 'Why This Outlet Fits', req_list: 'Submission Checklist', req_ready_prog: '{done} / {total} ready',
    btn_ready_send: 'Mark Ready & Resume', btn_need_more: 'Complete {n} remaining item(s)',
    btn_pick_lib: 'Pick from Library', btn_repick: 'Change', btn_upload_direct: 'Upload File', btn_upload_new: 'Upload New', btn_replace_img: 'Replace',
    btn_fill_note: 'Fill Details', btn_edit: 'Edit', preview_draft: 'Preview generated pitch draft',
    assets_reuse_note:'Upload to this product and select before sending.',
    task_running: 'Running · Next {cadence} {time}', task_paused: 'Paused', task_dry_run: 'Check current schedule', task_config: 'Configure',
    task_cap: 'Up to {n} per run', task_recent: 'Last run: {text}', task_prog_show: 'Search progress ▾', task_prog_hide: 'Hide progress ▴', task_view_out: 'View outputs →',
    task_empty_h: 'No scheduled tasks yet', task_empty_p: 'Each distribution channel runs on its own independent schedule. Create schedules only for the channels you want to maintain—they stay off until you toggle them on.',
    task_create_first: '+ Create First Schedule',
    task_prereq:'The DoMore snapshot is optional for channel discovery.',
    assets_next_nosync: 'Step 1: Sync your official website facts first, then head to Schedules to create your first task.',
    assets_next_ready: 'Website facts synced ✓ Next step: create and enable your first schedule.',
    facts_col1: 'Positioning & Core Capabilities', facts_col2: 'Approved Pitch Scenarios', facts_col3: 'Verified Official Pages',
    sync_meta: 'Synced from {url} · Last updated {time}',
    missing_items: '{n} item(s) missing', missing_ready: 'Ready to submit', manual_form_status: 'Manual web form',
    need_items_meta: '{n} item(s) missing', all_ready_meta: 'All items ready',
    cancel: 'Cancel', save: 'Save', create_project: 'Create Project', delete_task: 'Delete Schedule',
    modal_task_new: 'Create Schedule', modal_task_edit: 'Configure Schedule · {ch}',
    modal_ch_type: 'Channel Type', modal_cadence: 'Frequency', modal_time: 'Trigger Time (Project Timezone)', modal_limit: 'Max Items per Run',
    modal_markets: 'Target Markets (native-language discovery)', modal_task_tip: 'Registers a paused scheduled task—nothing is sent until you turn the switch on.',
    modal_task_save: 'Save Schedule', modal_task_create: 'Create Schedule',
    modal_upload_title: 'Upload Image or Video', modal_dropzone: 'Click to choose a local image or video file',
    modal_asset_name: 'Asset Name', modal_asset_cat: 'Category', modal_asset_purpose: 'Usage Description (for auto-matching)',
    modal_upload_add: 'Add to Library', modal_upload_link: 'Upload & Attach',
    modal_edit_asset: 'Edit Asset Details', modal_delete_asset: 'Delete Asset', modal_specs: 'Specs: {specs}',
    modal_new_proj: 'New Project', modal_proj_domain: 'Domain & Audience (guides vertical discovery)',
    modal_mark_title: 'Mark Submitted: {media}', modal_mark_url: 'Listing or receipt URL (optional)', modal_mark_note: 'Note (optional)', modal_mark_confirm: 'Archive as Submitted',
    modal_pick_title: 'Select from Library: {title}', modal_pick_confirm: 'Attach Selected',
    modal_note_field: 'Details', modal_note_save: 'Save Details',
    modal_ver_title: 'Official Site Sync History',
    save_pending_prefix: 'Unsaved: ', save_more: ' (+{n} total)', diff_name: 'Project name changed', diff_domain: 'Domain changed', diff_site: 'Website URL changed', diff_sig: 'Signature changed', diff_tz: 'Timezone changed',
    toast_lang: 'Workbench language switched to English',
    toast_saved: 'Project settings saved; schedules keep their current state',
    toast_discarded: 'Unsaved changes discarded',
    toast_synced: 'Official product facts synced',
    toast_stop_first: 'Pause a running schedule before editing its configuration'
  },
  ja: {
    page_title: 'チャネル配信ワークベンチ',
    nav_inbox: '受信と対応', nav_tasks: '配信タスク', nav_assets: '製品と素材', nav_settings: '設定',
    tab_replies: '返信と通知', tab_pending: '要対応', tab_sent: '送信済み', tab_system: '実行履歴',
    ch_all: 'すべてのチャネル', ch_media: 'メディア・コラム', ch_directories: 'ディレクトリ・掲載サイト', ch_appstores: 'アプリストア・ソフト掲載',
    ch_media_desc: '分野に合わせて専門メディア・業界誌・ブログ・ニュースレターを探索',
    ch_directories_desc: '製品ディレクトリやツール一覧サイトを探索し入力パックを準備',
    ch_appstores_desc: 'ソフト掲載サイト・アプリストアのページと素材を継続管理',
    m_DE: 'ドイツ', m_GB: 'イギリス', m_US: 'アメリカ', m_FR: 'フランス', m_JP: '日本', m_GLOBAL: 'グローバル',
    cad_daily: '毎日', cad_weekdays: '平日毎日', cad_mwf: '毎週 月・水・金',
    tasks_title: '配信タスク', tasks_new:'毎日の検索を設定', tasks_add_more:'その他のチャネル（未接続）',
    btn_sync_now: '今すぐ同期', btn_go_create_task: '定期タスクを作成 →',
    assets_facts_title: '製品情報', btn_version_history: '更新履歴', btn_sync_site: '取得して整理',
    assets_media_title: '画像・動画アセット', assets_media_sub:'1 件 20 MB まで。送信前に添付ファイルを選択できます。',
    btn_upload_media:'画像・動画をアップロード', btn_upload_now: '今すぐアップロード',
    asset_all: 'すべて', asset_screenshot:'画像', asset_video: 'デモ動画', asset_brand: 'ロゴ・カバー',
    settings_title: '設定', settings_sub:'現在の製品情報、表示言語、タイムゾーンを設定します。',
    sec_project: 'プロジェクト', lbl_proj_name: 'プロジェクト名', desc_proj_name: 'ワークベンチ内で製品を識別する名前',
    lbl_domain:'分野', lbl_audience:'対象ユーザー', desc_audience:'新しい下書きに使用します', desc_domain:'初回検索のキーワード',
    lbl_site: '公式サイト URL', desc_site:'新しい下書きに使う製品の完全な URL',
    lbl_signature: '送信署名', desc_signature: 'メールの表示名および末尾の署名',
    sec_mailbox: 'メールと送信モード', lbl_mailbox: '接続中のメール', desc_mailbox: '本番メール未接続。実行可否は現在の環境で確認します。本番送信は無効です。', btn_connect_mail:'Gmail に接続',
    sec_locale: '言語とタイムゾーン', lbl_language: '表示言語', desc_language: 'ワークベンチの表示言語（各市場向けの現地語執筆には影響しません）',
    lbl_timezone: '標準タイムゾーン', desc_timezone: '日次上限と定期タスクの実行時刻の基準',
    tz_shanghai: '上海（中国標準時）', tz_berlin: 'ベルリン（中央ヨーロッパ時間）', tz_london: 'ロンドン（GMT）', tz_ny: 'ニューヨーク（東部時間）', tz_tokyo: '東京（日本標準時）',
    save_unsaved: '未保存の変更があります', btn_discard: '破棄', btn_save_changes: '変更を保存',
    menu_sub: '{on} 件稼働中 · {replies} 件の返信', menu_new_project:'+ 製品を追加',
    empty_stage_h: 'まだ配信結果がありません',
    empty_stage_nosync: '先に「製品と素材」で公式サイトを同期してから、「配信タスク」を作成してください。',
    empty_stage_notask: '製品情報の同期が完了しました。「配信タスク」からチャネルごとの定期タスクを作成できます。',
    empty_stage_idle: 'タスクは未実行です。「配信タスク」でスイッチをオンにするかテスト実行してください。',
    empty_btn_sync: '公式サイトを同期 →', empty_btn_tasks: '配信タスクへ →',
    empty_select: '左側の項目を選択して詳細を表示します。', empty_pending: 'この条件の要対応項目はありません。', empty_category: 'このカテゴリの記録はありません。',
    open_mailbox: 'メールで返信を開く ↗', view_mail_log: '送信履歴を見る ↗', view_assets: '素材ライブラリを見る →',
    orig_email: '元のメール', detail_record: '詳細記録', toggle_pitch: '送信済みの提案内容を見る',
    mark_submitted: '提出済みにする', open_submit_page: '提出フォームを開く ↗', why_manual: '手動提出が必要な理由',
    form_kit: 'フォーム入力コピーパック', form_kit_sub: '公式サイトの同期情報から自動生成済み', copy: 'コピー', copied: 'コピー済 ✓',
    matched_assets: '添付画像・素材', matched_assets_sub: '「製品と素材」から自動マッチ', open_assets: '素材庫を開く',
    manual_meta: 'ログイン・認証が必要', manual_foot_note: '提出後に「提出済みにする」を押すと重複送信を防ぎ記録されます。',
    btn_skip: '今回はスキップ', btn_skip_media: 'この媒体をスキップ',
    why_worth: '提案する理由', req_list: '提出チェックリスト', req_ready_prog: '準備完了 {done} / {total}',
    btn_ready_send: '準備完了・配信を再開', btn_need_more: '残り {n} 項目を補完すると配信可能',
    btn_pick_lib: '素材庫から選択', btn_repick: '再選択', btn_upload_direct: 'アップロード', btn_upload_new: '新規アップロード', btn_replace_img: '画像を変更',
    btn_fill_note: '補足を入力', btn_edit: '編集', preview_draft: '生成済み下書きをプレビュー',
    assets_reuse_note:'製品に保存し、送信時に選択します。',
    task_running: '稼働中 · 次回 {cadence} {time}', task_paused: '一時停止中', task_dry_run: '現在の予定を確認', task_config: '設定',
    task_cap: '1 回あたり最大 {n} 件', task_recent: '前回：{text}', task_prog_show: '探索進捗 ▾', task_prog_hide: '進捗を閉じる ▴', task_view_out: '結果を見る →',
    task_empty_h: '定期タスクがまだありません', task_empty_p: '各チャネルは独立した定期タスクで稼働します。運用したいチャネルだけ作成し、内容を確認してからスイッチをオンにしてください。',
    task_create_first: '+ 最初の定期タスクを作成',
    task_prereq:'チャネル検索に DoMore のスナップショットは不要です。',
    assets_next_nosync: 'ステップ 1：まず公式サイトを同期し、次に「配信タスク」を作成してください。',
    assets_next_ready: '公式サイト同期済み ✓ 次は「配信タスク」で定期タスクを作成します。',
    facts_col1: '製品概要と主な機能', facts_col2: '提案に使える利用シーン', facts_col3: '確認済みの公式ページ',
    sync_meta: '同期元 {url} · 最終同期 {time}',
    missing_items: '不足 {n} 件', missing_ready: '準備完了・送信可能', manual_form_status: '手動フォーム提出',
    need_items_meta: '残り {n} 項目不足', all_ready_meta: 'すべて準備完了',
    cancel: 'キャンセル', save: '保存', create_project: 'プロジェクト作成', delete_task: 'タスクを削除',
    modal_task_new: '定期タスクを作成', modal_task_edit: '定期タスク設定 · {ch}',
    modal_ch_type: 'チャネル種別', modal_cadence: '実行頻度', modal_time: '実行時刻（標準タイムゾーン）', modal_limit: '1 回あたりの上限数',
    modal_markets: '対象市場（現地語で自動探索）', modal_task_tip: '作成時は停止状態で登録されます。スイッチをオンにすると予定時刻に稼働します。',
    modal_task_save: '設定を保存', modal_task_create: '定期タスクを作成',
    modal_upload_title: '画像・動画をアップロード', modal_dropzone: 'ローカルの画像または動画ファイルを選択',
    modal_asset_name: '素材名', modal_asset_cat: 'カテゴリ', modal_asset_purpose: '用途説明（自動マッチングに使用）',
    modal_upload_add: '素材庫に追加', modal_upload_link: 'アップロードして紐付け',
    modal_edit_asset: '素材情報を編集', modal_delete_asset: '素材を削除', modal_specs: '仕様：{specs}',
    modal_new_proj: '新規プロジェクト作成', modal_proj_domain: '分野・ターゲット層（専門チャネルの探索基準）',
    modal_mark_title: '提出済みとして記録：{media}', modal_mark_url: '掲載ページまたは控え URL（任意）', modal_mark_note: 'メモ（任意）', modal_mark_confirm: '提出済みにアーカイブ',
    modal_pick_title: '素材庫から選択：{title}', modal_pick_confirm: '選択した素材を紐付け',
    modal_note_field: '補足内容', modal_note_save: '保存',
    modal_ver_title: '公式サイト同期履歴',
    save_pending_prefix: '未保存：', save_more: ' 他 {n} 件', diff_name: 'プロジェクト名変更', diff_domain: '分野変更', diff_site: '公式サイト変更', diff_sig: '署名変更', diff_tz: 'タイムゾーン変更',
    toast_lang: '表示言語を日本語に切り替えました',
    toast_saved: '設定を保存しました（タスクの稼働状態は維持されます）',
    toast_discarded: '未保存の変更を破棄しました',
    toast_synced: '最新の公式サイト情報を同期しました',
    toast_stop_first: '稼働中のタスクは一度オフにしてから編集してください'
  },
  de: {
    page_title: 'Kanal-Workbench Vorschau',
    nav_inbox: 'Posteingang', nav_tasks: 'Zeitpläne', nav_assets: 'Produkt & Assets', nav_settings: 'Einstellungen',
    tab_replies: 'Antworten', tab_pending: 'Offen', tab_sent: 'Gesendet', tab_system: 'Aktivität',
    ch_all: 'Alle Kanäle', ch_media: 'Medien & Kolumnen', ch_directories: 'Verzeichnisse', ch_appstores: 'App-Stores & Portale',
    ch_media_desc: 'Passende Fachmedien, Blogs und Newsletter für Ihre Branche finden',
    ch_directories_desc: 'Produktverzeichnisse finden und Copy-Paste-Pakete vorbereiten',
    ch_appstores_desc: 'Download-Portale und App-Store-Einträge laufend aktuell halten',
    m_DE: 'Deutschland', m_GB: 'UK', m_US: 'USA', m_FR: 'Frankreich', m_JP: 'Japan', m_GLOBAL: 'Weltweit',
    cad_daily: 'Täglich', cad_weekdays: 'Werktags', cad_mwf: 'Mo / Mi / Fr',
    tasks_title: 'Verteilungs-Zeitpläne', tasks_new:'Tägliche Suche einrichten', tasks_add_more:'Weitere Kanäle (nicht verfügbar)',
    btn_sync_now: 'Website jetzt synchronisieren', btn_go_create_task: 'Ersten Zeitplan erstellen →',
    assets_facts_title: 'Produktfakten', btn_version_history: 'Verlauf', btn_sync_site: 'Erfassen und aufbereiten',
    assets_media_title: 'Bilder & Videos', assets_media_sub:'Bis 20 MB pro Datei. Anhänge vor dem Versand auswählen.',
    btn_upload_media:'Bild oder Video hochladen', btn_upload_now: 'Jetzt hochladen',
    asset_all: 'Alle', asset_screenshot:'Bilder', asset_video: 'Demo-Videos', asset_brand: 'Logos & Cover',
    settings_title: 'Einstellungen', settings_sub:'Produktdaten, Sprache und Zeitzone bearbeiten.',
    sec_project: 'Projekt', lbl_proj_name: 'Projektname', desc_proj_name: 'Kennzeichnet dieses Produkt in der Workbench',
    lbl_domain:'Branche', lbl_audience:'Zielgruppe', desc_audience:'Wird in neue Entwürfe übernommen', desc_domain:'Vorgabe für die erste Suche',
    lbl_site: 'Offizielle Website', desc_site:'Vollständige Produkt-URL für neue Entwürfe',
    lbl_signature: 'Absender-Signatur', desc_signature: 'Anzeigename und Grußformel in E-Mails',
    sec_mailbox: 'Postfach & Versand', lbl_mailbox: 'Verbundenes Postfach', desc_mailbox: 'Kein Live-Postfach verbunden. Verfügbarkeit hängt von der Umgebung ab; Versand ist aus.', btn_connect_mail:'Gmail verbinden',
    sec_locale: 'Sprache & Zeitzone', lbl_language: 'Oberflächensprache', desc_language: 'Anzeigesprache der Workbench (Märkte werden weiterhin in Landessprache angeschrieben)',
    lbl_timezone: 'Standard-Zeitzone', desc_timezone: 'Basis für Tageslimits und Zeitpläne',
    tz_shanghai: 'Shanghai (CST)', tz_berlin: 'Berlin (MEZ)', tz_london: 'London (GMT)', tz_ny: 'New York (EST)', tz_tokyo: 'Tokio (JST)',
    save_unsaved: 'Ungespeicherte Änderungen', btn_discard: 'Verwerfen', btn_save_changes: 'Speichern',
    menu_sub: '{on} Zeitplan aktiv · {replies} Antworten', menu_new_project:'+ Produkt hinzufügen',
    empty_stage_h: 'Noch keine Kanal-Ergebnisse',
    empty_stage_nosync: 'Synchronisieren Sie zuerst die Website unter „Produkt & Assets“ und erstellen Sie danach einen Zeitplan.',
    empty_stage_notask: 'Produktfakten bereit. Erstellen Sie unter „Zeitpläne“ einen Zeitplan.',
    empty_stage_idle: 'Zeitplan wurde noch nicht ausgeführt. Aktivieren Sie ihn unter „Zeitpläne“.',
    empty_btn_sync: 'Website synchronisieren →', empty_btn_tasks: 'Zu Zeitplänen →',
    empty_select: 'Wählen Sie links einen Eintrag aus.', empty_pending: 'Keine offenen Aufgaben in diesem Filter.', empty_category: 'Keine Einträge in dieser Kategorie.',
    open_mailbox: 'Im Postfach antworten ↗', view_mail_log: 'E-Mail-Verlauf ↗', view_assets: 'Asset-Mediathek →',
    orig_email: 'Original-E-Mail', detail_record: 'Aktivitätsprotokoll', toggle_pitch: 'Gesendeten Entwurf anzeigen',
    mark_submitted: 'Als eingereicht markieren', open_submit_page: 'Formular öffnen ↗', why_manual: 'Warum manuelle Einreichung nötig ist',
    form_kit: 'Formular-Schnellpaket', form_kit_sub: 'Aus geprüften Website-Fakten erstellt', copy: 'Kopieren', copied: 'Kopiert ✓',
    matched_assets: 'Passende Bilder & Dateien', matched_assets_sub: 'Automatisch aus Produkt & Assets zugeordnet', open_assets: 'Mediathek',
    manual_meta: 'Login & CAPTCHA erforderlich', manual_foot_note: 'Nach dem Absenden auf „Als eingereicht markieren“ klicken, um Duplikate zu vermeiden.',
    btn_skip: 'Überspringen', btn_skip_media: 'Medium überspringen',
    why_worth: 'Warum sich die Einreichung lohnt', req_list: 'Checkliste vor Versand', req_ready_prog: '{done} / {total} bereit',
    btn_ready_send: 'Bereit melden & fortfahren', btn_need_more: 'Noch {n} Punkt(e) ergänzen',
    btn_pick_lib: 'Aus Mediathek', btn_repick: 'Ändern', btn_upload_direct: 'Hochladen', btn_upload_new: 'Neu hochladen', btn_replace_img: 'Ersetzen',
    btn_fill_note: 'Ergänzen', btn_edit: 'Bearbeiten', preview_draft: 'Entwurf anzeigen',
    assets_reuse_note:'Für dieses Produkt hochladen und vor dem Versand auswählen.',
    task_running: 'Aktiv · Nächster Lauf {cadence} {time}', task_paused: 'Pausiert', task_dry_run: 'Aktuellen Zeitplan prüfen', task_config: 'Konfigurieren',
    task_cap: 'Max. {n} pro Lauf', task_recent: 'Zuletzt: {text}', task_prog_show: 'Suchfortschritt ▾', task_prog_hide: 'Fortschritt ausblenden ▴', task_view_out: 'Ergebnisse →',
    task_empty_h: 'Noch keine Zeitpläne erstellt', task_empty_p: 'Jeder Kanal läuft über einen eigenen Zeitplan. Erstellen Sie nur die gewünschten Kanäle und aktivieren Sie sie nach Prüfung.',
    task_create_first: '+ Ersten Zeitplan erstellen',
    task_prereq:'Die Kanalsuche ist auch ohne DoMore-Snapshot möglich.',
    assets_next_nosync: 'Schritt 1: Website synchronisieren, danach ersten Zeitplan erstellen.',
    assets_next_ready: 'Website synchronisiert ✓ Weiter zu „Zeitpläne“.',
    facts_col1: 'Positionierung & Funktionen', facts_col2: 'Freigegebene Einsatzszenarien', facts_col3: 'Geprüfte Website-Seiten',
    sync_meta: 'Synchronisiert von {url} · Stand {time}',
    missing_items: '{n} Punkt(e) offen', missing_ready: 'Versandbereit', manual_form_status: 'Manuelles Webformular',
    need_items_meta: 'Noch {n} Punkt(e) offen', all_ready_meta: 'Alles vollständig',
    cancel: 'Abbrechen', save: 'Speichern', create_project: 'Projekt erstellen', delete_task: 'Zeitplan löschen',
    modal_task_new: 'Zeitplan erstellen', modal_task_edit: 'Zeitplan konfigurieren · {ch}',
    modal_ch_type: 'Kanaltyp', modal_cadence: 'Frequenz', modal_time: 'Ausführungszeit (Projekt-Zeitzone)', modal_limit: 'Max. Einträge pro Lauf',
    modal_markets: 'Zielmärkte (Suche in Landessprache)', modal_task_tip: 'Der Zeitplan ist zunächst deaktiviert. Erst nach Aktivierung des Schalters wird ausgeführt.',
    modal_task_save: 'Speichern', modal_task_create: 'Zeitplan erstellen',
    modal_upload_title: 'Bild oder Video hochladen', modal_dropzone: 'Lokale Bild- oder Videodatei auswählen',
    modal_asset_name: 'Dateiname', modal_asset_cat: 'Kategorie', modal_asset_purpose: 'Verwendungszweck (für Zuordnung)',
    modal_upload_add: 'Zur Mediathek hinzufügen', modal_upload_link: 'Hochladen & verknüpfen',
    modal_edit_asset: 'Asset bearbeiten', modal_delete_asset: 'Asset löschen', modal_specs: 'Format: {specs}',
    modal_new_proj: 'Neues Projekt', modal_proj_domain: 'Branche & Zielgruppe',
    modal_mark_title: 'Eingereicht erfassen: {media}', modal_mark_url: 'Eintrags- oder Bestätigungs-URL (optional)', modal_mark_note: 'Notiz (optional)', modal_mark_confirm: 'Als eingereicht archivieren',
    modal_pick_title: 'Aus Mediathek wählen: {title}', modal_pick_confirm: 'Auswahl verknüpfen',
    modal_note_field: 'Ergänzung', modal_note_save: 'Speichern',
    modal_ver_title: 'Synchronisationsverlauf',
    save_pending_prefix: 'Ungespeichert: ', save_more: ' (+{n} gesamt)', diff_name: 'Projektname geändert', diff_domain: 'Branche geändert', diff_site: 'Website geändert', diff_sig: 'Signatur geändert', diff_tz: 'Zeitzone geändert',
    toast_lang: 'Oberflächensprache auf Deutsch umgestellt',
    toast_saved: 'Einstellungen gespeichert; Zeitpläne bleiben unverändert',
    toast_discarded: 'Änderungen verworfen',
    toast_synced: 'Website-Fakten synchronisiert',
    toast_stop_first: 'Laufenden Zeitplan vor dem Bearbeiten bitte pausieren'
  }
};

const extended=['zh-TW','ko','fr','es','pt','it','ru','ar','hi','id','th','vi'];
let preference='zh-CN',currentLang=preference;
export function resolveLanguage(tags){
 for(const tag of tags){
  try{
   const locale=new Intl.Locale(tag);
   if(locale.language==='zh')return locale.maximize().script==='Hant'?'zh-TW':'zh-CN';
   if(Object.hasOwn(I18N,locale.language))return locale.language;
  }catch{}
 }
 return 'en';
}
export function languagePreference(){return preference}
export function getLang(){return currentLang}
export function setLang(code){
 preference=code==='system'||Object.hasOwn(I18N,code)?code:'zh-CN';
 currentLang=preference==='system'?resolveLanguage(globalThis.navigator?.languages??[globalThis.navigator?.language]):preference;
}
// The approved profile schema remains four-language, independent from email localization.
export function profileLanguage(lang){
 if(lang==='zh-TW')return 'zh-CN';
 return ['zh-CN','ja','en','de'].includes(lang)?lang:'en';
}

export function t(key, vars = {}) {
  const dict = I18N[currentLang] || I18N['zh-CN'];
  let str = dict[key] ?? I18N['zh-CN'][key] ?? key;
  for (const [k, v] of Object.entries(vars)) str = str.replaceAll(`{${k}}`, String(v));
  return str;
}

// 业务内容保持来源语言。
export function lt(str) { return str ?? ''; }

export function ltime(str) {
  if (!str || currentLang === 'zh-CN') return str;
  if (currentLang === 'ja') {
    return str.replace('今天', '今日').replace('昨天', '昨日').replace('刚刚', 'たった今')
      .replace(/(\d+)\s*月\s*(\d+)\s*日/, '$1/$2');
  }
  if (currentLang === 'de') {
    return str.replace('今天', 'Heute').replace('昨天', 'Gestern').replace('刚刚', 'Gerade eben')
      .replace(/11\s*月\s*(\d+)\s*日/, '$1. Nov.').replace(/12\s*月\s*(\d+)\s*日/, '$1. Dez.');
  }
  return str.replace('今天', 'Today').replace('昨天', 'Yesterday').replace('刚刚', 'Just now')
    .replace(/11\s*月\s*(\d+)\s*日/, 'Nov $1').replace(/12\s*月\s*(\d+)\s*日/, 'Dec $1');
}

export function lcountry(str) {
  const map = { DE:'m_DE',GB:'m_GB',US:'m_US',FR:'m_FR',JP:'m_JP',GLOBAL:'m_GLOBAL', '德国': 'm_DE', '英国': 'm_GB', '美国': 'm_US', '法国': 'm_FR', '日本': 'm_JP', '全球': 'm_GLOBAL' };
  return map[str] ? t(map[str]) : str;
}

export function cadenceLabel(code) { return t('cad_' + code); }
export function marketName(code) { return t('m_' + code); }
export function channelName(id) { return t('ch_' + id); }
export function channelDesc(id) { return t('ch_' + id + '_desc'); }

export function applyLanguageToDom(projectName, syncSelectsFn) {
  const dict = I18N[currentLang] || I18N['zh-CN'];
  document.documentElement.lang = currentLang;
  document.documentElement.dir = currentLang==='ar'?'rtl':'ltr';
  document.title = `${projectName} · ${dict.page_title}`;
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.dataset.i18n;
    if (dict[key]) el.textContent = dict[key];
  });
  for (const [selector,key] of [['.segmented-nav','nav_label'],['.inbox-toolbar .filter-tabs','filter_label'],['#inbox-channel-filter','channel_filter'],['.inbox-list-pane','message_list'],['.asset-filter-bar','asset_filter'],['#modal-close','close']]) document.querySelector(selector)?.setAttribute('aria-label',t(key));
  for(const [id,key] of [['inbox','nav_inbox'],['tasks','nav_tasks'],['assets','nav_assets'],['settings','nav_settings']]) document.getElementById('view-'+id)?.setAttribute('aria-label',t(key));
  if (syncSelectsFn) syncSelectsFn();
}

// 一期真实能力与受限动作的四语界面合同。
const implementationCopy = {
  'zh-CN': {
    page_title:'渠道运营工作台', metadata_boundary:'已保存的草稿和定时搜索词不会随资料变更。', reload_baseline:'重读保存基线', custom_timezone:'自定义运行时区', custom_timezone_help:'可保留已有合法时区别名，或输入受支持的时区配置值。', phase2:'此操作需二期后端支持，当前不会保存或提交。', snapshot_import:'导入已审查官网快照', snapshot_note:'导入现有已审查快照，不会实时抓取官网。', snapshot_saved:'官网快照已保存并回读。', save_ok:'更改已保存', saved_summary:'已保存摘要', no_original:'当前接口未提供原信正文；请通过已有原信入口查看。', no_link:'暂无原始记录入口。', restore:'执行受控素材复核', restore_note:'仅复核现有受控素材，不表示已投递，也不会关联所选本地文件。', restore_ok:'复核结果已回读；请核对稿件状态，尚未投递。', skip_ok:'处置已保存并回读。', bind_schedule:'绑定现有媒体日程', action_ok:'操作结果已回读。', copy_failed:'复制未完成，请手动选择文本。', assets_metadata:'仅显示已保存素材元数据，不自动加载外站图片。', unknown:'未知', schedule_bound:'现有日程已绑定', schedule_unbound:'现有日程尚未绑定', view_history:'已保存历史', no_history:'暂无已保存历史。', close:'关闭', nav_label:'工作台导航', filter_label:'事项分类', channel_filter:'按来源渠道筛选', message_list:'消息列表', asset_filter:'素材类型', settings_lock:'请先成功读取状态并停止任务后再保存。', missing_ready:'素材状态待核实', btn_ready_send:'执行受控素材复核', assets_reuse_note:'上传到当前产品，发送时手动选择。', toast_synced:'已导入并回读现有官网快照。', toast_saved:'配置已保存并回读，任务保持关闭。', empty_stage_idle:'尚无当前筛选的业务记录，可在分发任务查看现有受控日程。', task_prereq:'可导入 DoMore 官网快照。公开渠道发现无需导入。', task_empty_p:'一期仅复用现有媒体日程，其他渠道任务创建与持久化属于二期。', assets_media_sub:'单个文件最大 20 MB，可在确认发信时选择附件。'
  },
  en: {
    page_title:'Channel Workbench', metadata_boundary:'Existing drafts and scheduled search terms stay unchanged.', reload_baseline:'Reload saved baseline', custom_timezone:'Custom runtime timezone', custom_timezone_help:'Keep a valid saved alias or enter a supported timezone value.', phase2:'This action needs phase-two backend support. Nothing will be saved or submitted.', snapshot_import:'Import reviewed website snapshot', snapshot_note:'Imports the existing reviewed snapshot; does not fetch the live website.', snapshot_saved:'Website snapshot saved and read back.', save_ok:'Changes saved', saved_summary:'Saved summary', no_original:'The API does not provide the original email body. Use an existing original-message link.', no_link:'No original record link available.', restore:'Run controlled material check', restore_note:'Checks existing controlled materials only. Does not submit a pitch or bind selected local files.', restore_ok:'Check result read back. Review the draft status; it has not been submitted.', skip_ok:'Disposition saved and read back.', bind_schedule:'Bind existing media schedule', action_ok:'Action result read back.', copy_failed:'Copy failed. Please select the text manually.', assets_metadata:'Saved asset metadata only; external images are not loaded automatically.', unknown:'Unknown', schedule_bound:'Existing schedule bound', schedule_unbound:'Existing schedule not bound', view_history:'Saved history', no_history:'No saved history.', close:'Close', nav_label:'Workbench navigation', filter_label:'Activity category', channel_filter:'Filter by source channel', message_list:'Message list', asset_filter:'Asset type', settings_lock:'Read the current state successfully and stop the task before saving.', missing_ready:'Material status needs verification', btn_ready_send:'Run controlled material check', assets_reuse_note:'Upload to this product and select before sending.', toast_synced:'Existing website snapshot imported and read back.', toast_saved:'Configuration saved and read back. Tasks remain stopped.', empty_stage_idle:'No saved activity matches this filter. See Schedules for the existing controlled schedule.', task_prereq:'The DoMore snapshot is optional for channel discovery.', task_empty_p:'Phase one reuses the existing media schedule. Other channel creation and persistence belong to phase two.', assets_media_sub:'Up to 20 MB per file. Select attachments before sending.'
  },
  ja: {
    page_title:'チャネル運用ワークスペース', metadata_boundary:'保存済みの下書きと定期検索語は変更されません。', reload_baseline:'保存済み基準を再読込', custom_timezone:'任意の実行タイムゾーン', custom_timezone_help:'有効な保存済み別名を保持するか、対応する値を入力できます。', phase2:'この操作には第2期のバックエンドが必要です。保存や送信は行いません。', snapshot_import:'確認済みサイトスナップショットを取込', snapshot_note:'既存の確認済みスナップショットを取り込みます。現在のサイトは取得しません。', snapshot_saved:'スナップショットの保存と再読込が完了しました。', save_ok:'変更を保存しました', saved_summary:'保存済み要約', no_original:'APIはメール原文を提供しません。利用可能な原文リンクで確認してください。', no_link:'元の記録へのリンクはありません。', restore:'素材の制御チェックを実行', restore_note:'既存の制御素材のみを確認します。投稿送信やローカルファイルの関連付けは行いません。', restore_ok:'確認結果を再読込しました。下書きの状態を確認してください。未送信です。', skip_ok:'処置の保存と再読込が完了しました。', bind_schedule:'既存メディア予定を関連付け', action_ok:'操作結果を再読込しました。', copy_failed:'コピーできませんでした。手動で選択してください。', assets_metadata:'保存済み素材情報のみ表示し、外部画像は自動取得しません。', unknown:'不明', schedule_bound:'既存予定を関連付け済み', schedule_unbound:'既存予定は未関連付け', view_history:'保存済み履歴', no_history:'保存済み履歴はありません。', close:'閉じる', nav_label:'ワークスペースのナビゲーション', filter_label:'記録の分類', channel_filter:'元のチャネルで絞り込み', message_list:'メッセージ一覧', asset_filter:'素材の種類', settings_lock:'現在の状態を読み込み、タスクを停止してから保存してください。', missing_ready:'素材状態の確認が必要', btn_ready_send:'素材の制御チェックを実行', assets_reuse_note:'製品に保存し、送信時に選択します。', toast_synced:'既存サイトスナップショットを取込・再読込しました。', toast_saved:'設定を保存・再読込しました。タスクは停止状態です。', empty_stage_idle:'この絞り込みに保存済み記録はありません。既存の制御予定は分配タスクで確認できます。', task_prereq:'チャネル検索に DoMore のスナップショットは不要です。', task_empty_p:'第1期では既存メディア予定を利用します。他チャネルの作成と永続化は第2期です。', assets_media_sub:'1 件 20 MB まで。送信前に添付ファイルを選択できます。'
  },
  de: {
    page_title:'Kanal-Arbeitsbereich', metadata_boundary:'Gespeicherte Entwürfe und geplante Suchbegriffe bleiben unverändert.', reload_baseline:'Gespeicherte Basis neu laden', custom_timezone:'Eigene Laufzeit-Zeitzone', custom_timezone_help:'Gültige gespeicherte Aliasnamen bleiben erhalten. Unterstützte Zeitzonenwerte können eingegeben werden.', phase2:'Diese Aktion benötigt das Backend der zweiten Phase. Es wird nichts gespeichert oder übermittelt.', snapshot_import:'Geprüften Website-Snapshot importieren', snapshot_note:'Importiert den vorhandenen geprüften Snapshot; ruft die aktuelle Website nicht ab.', snapshot_saved:'Website-Snapshot gespeichert und erneut gelesen.', save_ok:'Änderungen gespeichert', saved_summary:'Gespeicherte Zusammenfassung', no_original:'Die API liefert keinen Originaltext. Nutzen Sie einen vorhandenen Link zur Originalnachricht.', no_link:'Kein Link zum Originaldatensatz verfügbar.', restore:'Kontrollierte Materialprüfung starten', restore_note:'Prüft nur vorhandenes kontrolliertes Material. Versendet keinen Beitrag und verknüpft keine lokalen Dateien.', restore_ok:'Prüfergebnis erneut gelesen. Bitte den Entwurfsstatus prüfen; es wurde nichts eingereicht.', skip_ok:'Bearbeitungsstatus gespeichert und erneut gelesen.', bind_schedule:'Vorhandenen Medienzeitplan binden', action_ok:'Aktionsergebnis erneut gelesen.', copy_failed:'Kopieren fehlgeschlagen. Bitte den Text manuell auswählen.', assets_metadata:'Nur gespeicherte Materialdaten; externe Bilder werden nicht automatisch geladen.', unknown:'Unbekannt', schedule_bound:'Vorhandener Zeitplan gebunden', schedule_unbound:'Vorhandener Zeitplan nicht gebunden', view_history:'Gespeicherter Verlauf', no_history:'Kein gespeicherter Verlauf.', close:'Schließen', nav_label:'Arbeitsbereich-Navigation', filter_label:'Aktivitätskategorie', channel_filter:'Nach Quellkanal filtern', message_list:'Nachrichtenliste', asset_filter:'Materialtyp', settings_lock:'Aktuellen Status erfolgreich lesen und Aufgabe vor dem Speichern stoppen.', missing_ready:'Materialstatus muss geprüft werden', btn_ready_send:'Kontrollierte Materialprüfung starten', assets_reuse_note:'Für dieses Produkt hochladen und vor dem Versand auswählen.', toast_synced:'Vorhandenen Website-Snapshot importiert und erneut gelesen.', toast_saved:'Konfiguration gespeichert und erneut gelesen. Aufgaben bleiben gestoppt.', empty_stage_idle:'Keine gespeicherten Aktivitäten für diesen Filter. Der kontrollierte Zeitplan steht unter Zeitpläne.', task_prereq:'Die Kanalsuche ist auch ohne DoMore-Snapshot möglich.', task_empty_p:'Phase eins nutzt den vorhandenen Medienzeitplan. Andere Kanäle und deren Speicherung gehören zu Phase zwei.', assets_media_sub:'Bis 20 MB pro Datei. Anhänge vor dem Versand auswählen.'
  }
};
for (const [lang, copy] of Object.entries(implementationCopy)) Object.assign(I18N[lang], copy);

for (const [lang,text] of Object.entries({"zh-CN":"仅统计当前已保存记录。未完整查收时不能确认零回复或没有待办。",en:"Counts cover saved records only. Incomplete mailbox checks cannot confirm zero replies or no pending work.",ja:"保存済み記録のみを集計します。受信確認が未完了の場合、返信ゼロや未処理なしとは判断できません。",de:"Gezählt werden nur gespeicherte Einträge. Unvollständige Postfachprüfungen bestätigen weder null Antworten noch fehlende Aufgaben."})) I18N[lang].inbox_scope=text;

for (const [lang,text] of Object.entries({"zh-CN":"确认已核对配置",en:"Confirm configuration reviewed",ja:"設定の確認完了",de:"Konfiguration geprüft bestätigen"})) I18N[lang].confirm_config=text;

for (const [lang,values] of Object.entries({"zh-CN":["是","否"],en:["Yes","No"],ja:["はい","いいえ"],de:["Ja","Nein"]})) {I18N[lang].yes=values[0];I18N[lang].no=values[1];}

for (const [lang,values] of Object.entries({"zh-CN":["已保存日报快照","日报尚待完成","每日最多 {n} 家"],en:["Saved daily snapshot","Daily report incomplete","Up to {n} daily"],ja:["保存済み日報","日報は未完了","1日最大 {n} 件"],de:["Gespeicherter Tagesbericht","Tagesbericht unvollständig","Höchstens {n} täglich"]})) {I18N[lang].report_saved=values[0];I18N[lang].report_pending=values[1];I18N[lang].task_cap=values[2];}

// 当前一期可编辑能力及原始证据标签。
for (const [lang,copy] of Object.entries({"zh-CN":{saved_evidence:"已保存依据（原文）"},en:{saved_evidence:"Saved evidence (original text)"},ja:{saved_evidence:"保存済みの根拠（原文）"},de:{saved_evidence:"Gespeicherter Beleg (Originaltext)"}})) Object.assign(I18N[lang],copy);

// 官网资料原文与已核对能力分层展示。
for (const [lang,text] of Object.entries({"zh-CN":"官网来源原文",en:"Official website source text",ja:"公式サイトの出典原文",de:"Originaltext der offiziellen Website"})) I18N[lang].website_source_original=text;

// 表单填写值保留原文，仅翻译工作台操作。
const formCopy={
 'zh-CN':['表单快速填写包','标题','正文','显示名','署名','产品网址','复制字段','已复制','配套素材','下载','已开始保存附件','该附件暂无可核验的下载来源','没有已绑定附件','没有可安全打开的提交页面','没有可用的快照字段','打开提交页面'],
 en:['Form filling package','Title','Body','Display name','Signature','Product URL','Copy field','Copied','Attachments','Download','Attachment save started','No verified download source is available','No bound attachments','No safe submission page is available','No snapshot fields are available','Open submission page'],
 ja:['フォーム入力パッケージ','タイトル','本文','表示名','署名','製品URL','項目をコピー','コピーしました','添付素材','ダウンロード','添付ファイルの保存を開始しました','検証済みのダウンロード元がありません','添付素材はありません','安全に開ける提出ページがありません','利用可能な保存済み項目がありません','提出ページを開く'],
 de:['Formularpaket','Titel','Text','Anzeigename','Signatur','Produkt-URL','Feld kopieren','Kopiert','Anhänge','Herunterladen','Speichern des Anhangs gestartet','Keine geprüfte Downloadquelle verfügbar','Keine gebundenen Anhänge','Keine sichere Einreichungsseite verfügbar','Keine gespeicherten Formularfelder verfügbar','Einreichungsseite öffnen']
};
for(const [lang,values] of Object.entries(formCopy))['package','title','body','displayName','signature','productUrl','copy','copied','attachments','download','downloaded','unavailable','no_attachments','no_url','empty','open'].forEach((key,index)=>{I18N[lang]['form_'+key]=values[index]});

// 日报和额度仅翻译界面标签，保存的业务摘要保持原语言。
const reportCopy={
 'zh-CN':['当日实际记录','已保存日报','业务日期：{date}','保存于 {time}','投递','已发送 {sent} · 待确认 {unknown} · 待表单 {pending} · 历史受控 {historical}','回复','编辑回复 {count}','查收完整','查收尚未完整；不能确认零回复','待处理 {count} 项','市场进度','新增 {added} · 已投递 {submitted} · 已跳过 {skipped}','异常与处理','暂无已保存明细','已用 {used} / 上限 {limit} · 剩余 {remaining}','投递额度（含预留）','当日调用额度','本次运行调用额度','日报生成失败','日报生成中','当日事件按业务日期统计；待处理和进度为当前读取时状态。','事件按报告日期统计；待处理和进度为保存时状态。','首次投稿','一次跟进','已发送','已确认提交','待表单提交','结果待核实','编辑回复','自动回执','退信','用户已回复','含义待核实'],
 en:['Today’s saved activity','Saved daily report','Business date: {date}','Saved at {time}','Deliveries','Sent {sent} · Unconfirmed {unknown} · Pending form {pending} · Historical controlled {historical}','Replies','Editorial replies {count}','Mailbox check complete','Mailbox check incomplete; zero replies unconfirmed','Needs action: {count}','Market progress','Added {added} · Submitted {submitted} · Skipped {skipped}','Exceptions and actions','No saved details','Used {used} / Limit {limit} · Remaining {remaining}','Delivery allowance (including reservations)','Daily call allowance','Current run call allowance','Daily report failed','Daily report in progress','Events follow the business date; pending actions and progress reflect the current snapshot.','Events follow the report date; pending actions and progress reflect the saved snapshot.','Initial pitch','One follow-up','Sent','Submission confirmed','Pending web form','Result unconfirmed','Editorial reply','Automatic receipt','Bounce','User replied','Meaning unconfirmed'],
 ja:['当日の保存済み記録','保存済み日報','業務日：{date}','保存日時 {time}','送信','送信済み {sent} · 未確認 {unknown} · フォーム待ち {pending} · 過去の制御記録 {historical}','返信','編集者からの返信 {count}','受信確認完了','受信確認が未完了のため返信ゼロは未確認','要対応 {count} 件','市場の進捗','追加 {added} · 送信 {submitted} · スキップ {skipped}','例外と対応','保存済み明細なし','使用 {used} / 上限 {limit} · 残り {remaining}','送信枠（予約を含む）','当日の呼出枠','今回の実行の呼出枠','日報の生成失敗','日報を生成中','イベントは業務日で集計し、要対応と進捗は現在の読込時点の状態です。','イベントは報告日で集計し、要対応と進捗は保存時点の状態です。','初回投稿','一度のフォローアップ','送信済み','提出確認済み','フォーム提出待ち','結果未確認','編集者の返信','自動受領通知','配信不能','ユーザー返信済み','内容未確認'],
 de:['Heutige gespeicherte Aktivitäten','Gespeicherter Tagesbericht','Geschäftsdatum: {date}','Gespeichert um {time}','Einreichungen','Gesendet {sent} · Unbestätigt {unknown} · Formular ausstehend {pending} · Historisch kontrolliert {historical}','Antworten','Redaktionelle Antworten {count}','Postfachprüfung vollständig','Postfachprüfung unvollständig; null Antworten unbestätigt','Zu bearbeiten: {count}','Marktfortschritt','Neu {added} · Eingereicht {submitted} · Übersprungen {skipped}','Ausnahmen und Maßnahmen','Keine gespeicherten Details','Verbraucht {used} / Limit {limit} · Verbleibend {remaining}','Versandkontingent (mit Reservierungen)','Tägliches Aufrufkontingent','Aufrufkontingent dieses Laufs','Tagesbericht fehlgeschlagen','Tagesbericht wird erstellt','Ereignisse folgen dem Geschäftsdatum; Aufgaben und Fortschritt entsprechen dem aktuellen Lesestand.','Ereignisse folgen dem Berichtsdatum; Aufgaben und Fortschritt entsprechen dem gespeicherten Stand.','Erste Einreichung','Einmalige Nachfrage','Gesendet','Einreichung bestätigt','Webformular ausstehend','Ergebnis unbestätigt','Redaktionelle Antwort','Automatische Bestätigung','Unzustellbar','Benutzer hat geantwortet','Bedeutung unbestätigt']
};
const reportKeys=['today','saved','date','at','deliveries','delivery_counts','replies','reply_count','complete','incomplete','todos','markets','market_counts','exceptions','empty','allowance','delivery_allowance','daily_allowance','run_allowance','failed','pending','current_scope','saved_scope','initial','followup','sent','confirmed','pending_form','unknown','editorial_reply','automatic_ack','bounce','user_reply','uncertain'];
for(const [lang,values] of Object.entries(reportCopy))reportKeys.forEach((key,index)=>{I18N[lang]['report_'+key]=values[index]});

for(const [lang,values] of Object.entries({'zh-CN':['已预留，待核实','请求已开始，待核实','记录冲突，待核实','历史受控记录，实际投递待核实','保存的投递凭据不完整，待核实'],en:['Reserved; verification pending','Request started; verification pending','Record conflict; verification pending','Historical controlled record; delivery unverified','Saved delivery receipt incomplete; verification pending'],ja:['予約済み・確認待ち','要求開始済み・確認待ち','記録の競合・確認待ち','過去の制御記録・実送信は未確認','保存済み送信証跡が不完全・確認待ち'],de:['Reserviert; Prüfung ausstehend','Anfrage gestartet; Prüfung ausstehend','Datensatzkonflikt; Prüfung ausstehend','Historischer kontrollierter Eintrag; Versand ungeprüft','Gespeicherter Versandbeleg unvollständig; Prüfung ausstehend']}))['reserved','request_started','conflict','succeeded','unverified_delivery'].forEach((key,index)=>{I18N[lang]['report_'+key]=values[index]});

for(const [lang,text] of Object.entries({'zh-CN':'读取于 {time}',en:'Read at {time}',ja:'読込日時 {time}',de:'Gelesen um {time}'}))I18N[lang].report_current_at=text;

const pageReloadCopy = {
 'zh-CN': {reload_page:'重新载入页面',page_reloaded:'页面已重新载入',reload_draft_warning:'重新载入会丢弃未保存的设置和草稿。是否放弃更改并重新载入？',reload_discard:'放弃更改并重新载入'},
 en: {reload_page:'Reload page',page_reloaded:'Page reloaded',reload_draft_warning:'Reloading discards unsaved settings and drafts. Discard changes and reload?',reload_discard:'Discard changes and reload'},
 ja: {reload_page:'ページを再読み込み',page_reloaded:'ページを再読み込みしました',reload_draft_warning:'再読み込みすると未保存の設定と下書きが失われます。変更を破棄して再読み込みしますか？',reload_discard:'変更を破棄して再読み込み'},
 de: {reload_page:'Seite neu laden',page_reloaded:'Seite neu geladen',reload_draft_warning:'Beim Neuladen gehen ungespeicherte Einstellungen und Entwürfe verloren. Änderungen verwerfen und neu laden?',reload_discard:'Änderungen verwerfen und neu laden'}
};
for (const [language,copy] of Object.entries(pageReloadCopy)) Object.assign(I18N[language],copy);

for(const [code,system,section] of [['zh-CN','跟随系统','语言'],['en','Use system language','Language'],['ja','システムに合わせる','言語'],['de','Systemsprache verwenden','Sprache']]){
 Object.assign(I18N[code],{follow_system:system,sec_locale:section});
}
const byEnglish=new Map();
for(const [index,code] of extended.entries()){
 const dictionary=translations.locales[code]??{};
 I18N[code]={...I18N.en,...dictionary};
 for(const [key,value]of Object.entries(dictionary)){
  const en=I18N.en[key];if(!en)continue;
  if(!byEnglish.has(en))byEnglish.set(en,[]);
  byEnglish.get(en)[index]=value;
 }
}
export function words(zh,en,ja,de){
 const index=extended.indexOf(currentLang);
 if(index<0)return ({'zh-CN':zh,en,ja,de}[currentLang]??en);
 return phrases[en]?.[index]??translations.messageLocales?.[en]?.[index]??taskLocales[en]?.[index]??assetLocales[en]?.[index]??byEnglish.get(en)?.[index]??(currentLang==='zh-TW'?zh:en);
}


export function automationLines(automation){
 if(!automation)return [];
 const statuses={
  off:words('未开启','Off','オフ','Aus'),
  syncing:words('同步中','Syncing','同期中','Wird synchronisiert'),
  active:words('已开启','Enabled','有効','Aktiv'),
  paused:words('已暂停','Paused','一時停止中','Pausiert'),
  missing:words('需要重新连接','Reconnect required','再接続が必要','Verbindung erforderlich'),
  unavailable:words('暂时无法确认运行状态','Status unavailable','状態を確認できません','Status nicht verfügbar')
 };
 const results={unchanged:words('官网未变化','Website unchanged','サイトに変更なし','Website unverändert'),review:words('待确认档案已生成','Profile ready for review','確認待ちプロフィールを作成済み','Profil zur Prüfung bereit'),completed:words('已完成','Completed','完了','Abgeschlossen'),pending:words('等待处理','Pending','処理待ち','Ausstehend'),running:words('正在处理','Running','処理中','In Bearbeitung'),failed:words('执行失败','Failed','失敗','Fehlgeschlagen'),partial:words('部分完成','Partially completed','一部完了','Teilweise abgeschlossen'),planned:words('市场计划已更新','Market plan updated','市場計画を更新済み','Marktplan aktualisiert')};
 const lines=[statuses[automation.status]??statuses.unavailable];
 const date=value=>{const d=new Date(value);return value&&Number.isFinite(+d)?d.toLocaleString(getLang(),{dateStyle:'medium',timeStyle:'short'}):null};
 const next=date(automation.nextAt),last=date(automation.lastAt);
 if(next)lines.push(words('下次执行','Next run','次回実行','Nächste Ausführung')+' · '+next);
 if(last)lines.push(words('上次执行','Last run','前回実行','Letzte Ausführung')+' · '+last);
 const result=results[automation.result]??results[automation.lastStatus];
 if(result)lines.push(words('执行结果','Run result','実行結果','Ergebnis')+' · '+result);
 return lines;
}
