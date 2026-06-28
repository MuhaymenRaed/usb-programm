/**
 * Central app catalog.
 *
 * APPS   — metadata for every installable app, keyed by the appId that the
 *          install pipeline (winget → local manifest → Scoop) uses. Keep ids
 *          in sync with electron/wingetMap.js, localManifests.js and
 *          appManifestMap.js.
 * LAYOUT — per-tab section structure. Each section lists app ids; TabView
 *          renders them and filters by search query.
 *
 * desc / descAr — short one-line descriptions shown on each card.
 *
 * Only apps with a verified install source are listed — every card installs
 * in-app (no USB, no browser tab). The catalog was trimmed on 2026-06-27 to
 * the curated set the user requested; removing an id here is all that's needed
 * to drop a card.
 */

export const APPS = {

  // ════════════════════════════ DRIVERS ════════════════════════════
  'driver-booster': {
    name: 'Driver Booster', version: 'Portable · Offline',
    desc: 'One-click scan & update for all PC drivers',
    descAr: 'فحص وتحديث جميع تعريفات الجهاز بنقرة واحدة',
    icon: 'ti-rocket', iconColor: '#2DA8F0', iconBg: 'rgba(45,168,240,0.12)',
  },
  'nvidia-app': {
    name: 'NVIDIA App', version: 'Latest',
    desc: 'NVIDIA drivers & GeForce updates', descAr: 'تعريفات نيفيديا وتحديثات جيفورس',
    icon: 'ti-device-tv', iconColor: '#76B900', iconBg: 'rgba(118,185,0,0.12)',
  },
  'intel-driver': {
    name: 'Intel Driver & Support', version: 'Official',
    desc: 'Auto-detects & installs Intel drivers', descAr: 'كشف وتثبيت تعريفات إنتل تلقائياً',
    icon: 'ti-cpu', iconColor: '#0071C5', iconBg: 'rgba(0,113,197,0.10)',
  },
  'snappy-driver': {
    name: 'Snappy Driver Installer', version: 'Offline',
    desc: 'Offline driver packs for any PC', descAr: 'حزم تعريفات للعمل دون إنترنت',
    icon: 'ti-cpu', iconColor: '#E07060', iconBg: 'rgba(180,80,60,0.12)',
  },

  // ═══════════════════════════ ACTIVATION ══════════════════════════
  'activate-windows': {
    name: 'Activate Windows', version: 'Offline · RAR',
    desc: 'Microsoft Activation Scripts (extract & run)', descAr: 'سكربتات تفعيل ويندوز (فك الضغط ثم التشغيل)',
    icon: 'ti-brand-windows', iconColor: '#4A9EE8', iconBg: 'rgba(60,140,220,0.12)',
  },
  'activate-office': {
    name: 'Microsoft Office 2019', version: 'Offline · RAR',
    desc: 'Office 2019 Pro Plus — offline installer', descAr: 'أوفيس 2019 برو بلس — مثبّت دون اتصال',
    icon: 'ti-brand-office', iconColor: '#D83B01', iconBg: 'rgba(216,59,1,0.12)',
  },
  'activate-idm': {
    name: 'IDM + Activation', version: 'Offline · RAR',
    desc: 'Internet Download Manager with activation', descAr: 'إنترنت داونلود مانجر مع التفعيل',
    icon: 'ti-cloud-download', iconColor: '#E63B2E', iconBg: 'rgba(230,59,46,0.12)',
  },

  // ════════════════════════════ BROWSERS ═══════════════════════════
  'chrome': {
    name: 'Google Chrome', version: 'Latest',
    desc: 'Fast, secure browser by Google', descAr: 'متصفح سريع وآمن من جوجل',
    icon: 'ti-brand-chrome', iconColor: '#4A9EE8', iconBg: 'rgba(60,140,220,0.12)',
  },
  'firefox': {
    name: 'Mozilla Firefox', version: 'Latest',
    desc: 'Privacy-focused open browser', descAr: 'متصفح مفتوح يركز على الخصوصية',
    icon: 'ti-brand-firefox', iconColor: '#E07030', iconBg: 'rgba(220,100,30,0.12)',
  },
  'opera': {
    name: 'Opera', version: 'Latest',
    desc: 'Browser with built-in VPN & ad-block', descAr: 'متصفح مع VPN ومانع إعلانات',
    icon: 'ti-brand-opera', iconColor: '#FF1B2D', iconBg: 'rgba(255,27,45,0.1)',
  },
  'brave': {
    name: 'Brave', version: 'Latest',
    desc: 'Blocks ads & trackers by default', descAr: 'يحجب الإعلانات والمتعقبات تلقائياً',
    icon: 'ti-shield', iconColor: '#FB542B', iconBg: 'rgba(251,84,43,0.12)',
  },

  // ════════════════════════ DOWNLOAD MANAGERS ══════════════════════
  'fdm': {
    name: 'Free Download Manager', version: 'Latest',
    desc: 'Free download accelerator', descAr: 'مسرّع تنزيلات مجاني',
    icon: 'ti-arrow-bar-to-down', iconColor: '#3EC87A', iconBg: 'rgba(30,180,100,0.12)',
  },
  'eagleget': {
    name: 'EagleGet', version: 'Latest',
    desc: 'Free all-in-one downloader', descAr: 'مدير تنزيل مجاني شامل',
    icon: 'ti-download', iconColor: '#E0A030', iconBg: 'rgba(224,160,48,0.12)',
  },
  'transmission': {
    name: 'Transmission', version: 'Latest',
    desc: 'Lightweight torrent client', descAr: 'عميل تورنت خفيف',
    icon: 'ti-magnet', iconColor: '#D9342B', iconBg: 'rgba(217,52,43,0.12)',
  },
  'aria2': {
    name: 'aria2', version: 'Latest',
    desc: 'Multi-protocol CLI downloader', descAr: 'أداة تنزيل أوامرية متعددة',
    icon: 'ti-terminal-2', iconColor: '#607D8B', iconBg: 'rgba(96,125,139,0.12)',
  },
  'yt-dlp': {
    name: 'yt-dlp', version: 'Latest',
    desc: 'Download video from many sites', descAr: 'تنزيل الفيديو من مواقع عديدة',
    icon: 'ti-brand-youtube', iconColor: '#FF0000', iconBg: 'rgba(255,0,0,0.10)',
  },

  // ═══════════════════════════ REMOTE & CLOUD ══════════════════════
  'anydesk': {
    name: 'AnyDesk', version: 'Latest',
    desc: 'Fast remote desktop access', descAr: 'وصول سريع لسطح المكتب عن بعد',
    icon: 'ti-cast', iconColor: '#E8453C', iconBg: 'rgba(232,69,60,0.12)',
  },
  'teamviewer': {
    name: 'TeamViewer 15', version: 'Latest',
    desc: 'Remote control & support', descAr: 'تحكم ودعم عن بعد',
    icon: 'ti-users', iconColor: '#1D71B8', iconBg: 'rgba(29,113,184,0.12)',
  },
  'rustdesk': {
    name: 'RustDesk', version: 'Latest',
    desc: 'Open-source remote desktop', descAr: 'سطح مكتب بعيد مفتوح المصدر',
    icon: 'ti-device-desktop', iconColor: '#1FBC9C', iconBg: 'rgba(31,188,156,0.12)',
  },
  'parsec': {
    name: 'Parsec', version: 'Latest',
    desc: 'Low-latency remote & gaming', descAr: 'تحكم بعيد منخفض زمن الاستجابة',
    icon: 'ti-cast', iconColor: '#235EF4', iconBg: 'rgba(35,94,244,0.12)',
  },
  'google-drive': {
    name: 'Google Drive', version: 'Latest',
    desc: 'Sync files to Google cloud', descAr: 'مزامنة الملفات مع سحابة جوجل',
    icon: 'ti-brand-google-drive', iconColor: '#3EC87A', iconBg: 'rgba(30,180,100,0.12)',
  },
  'dropbox': {
    name: 'Dropbox', version: 'Latest',
    desc: 'Cloud file storage & sync', descAr: 'تخزين ومزامنة الملفات سحابياً',
    icon: 'ti-box', iconColor: '#4A9EE8', iconBg: 'rgba(60,140,220,0.12)',
  },
  'megasync': {
    name: 'MEGAsync', version: 'Latest',
    desc: 'Encrypted cloud storage sync', descAr: 'مزامنة تخزين سحابي مشفّر',
    icon: 'ti-cloud', iconColor: '#D9272E', iconBg: 'rgba(217,39,46,0.12)',
  },
  'nextcloud': {
    name: 'Nextcloud', version: 'Latest',
    desc: 'Self-hosted cloud sync client', descAr: 'عميل مزامنة سحابة ذاتية',
    icon: 'ti-cloud', iconColor: '#0082C9', iconBg: 'rgba(0,130,201,0.12)',
  },

  // ══════════════════════════ MESSAGING ════════════════════════════
  'telegram': {
    name: 'Telegram', version: 'Latest',
    desc: 'Fast cloud-based messaging', descAr: 'مراسلة سحابية سريعة',
    icon: 'ti-brand-telegram', iconColor: '#2AABEE', iconBg: 'rgba(42,171,238,0.12)',
  },
  'discord': {
    name: 'Discord', version: 'Latest',
    desc: 'Voice, video & text chat', descAr: 'دردشة صوت وفيديو ونص',
    icon: 'ti-brand-discord', iconColor: '#5865F2', iconBg: 'rgba(88,101,242,0.12)',
  },
  'zoom': {
    name: 'Zoom', version: 'Latest',
    desc: 'Video meetings & webinars', descAr: 'اجتماعات فيديو وندوات',
    icon: 'ti-video', iconColor: '#2D8CFF', iconBg: 'rgba(45,140,255,0.12)',
  },
  'slack': {
    name: 'Slack', version: 'Latest',
    desc: 'Team messaging & collaboration', descAr: 'مراسلة وتعاون للفرق',
    icon: 'ti-brand-slack', iconColor: '#E01E5A', iconBg: 'rgba(224,30,90,0.12)',
  },
  'trillian': {
    name: 'Trillian', version: 'Latest',
    desc: 'Unified business messenger', descAr: 'مراسلة موحدة للأعمال',
    icon: 'ti-message', iconColor: '#1FA0E0', iconBg: 'rgba(31,160,224,0.12)',
  },

  // ════════════════════════ TESTING TOOLS ══════════════════════════
  'prime95': {
    name: 'Prime95', version: 'Latest',
    desc: 'CPU torture / stress test', descAr: 'اختبار إجهاد المعالج',
    icon: 'ti-flame', iconColor: '#E53935', iconBg: 'rgba(229,57,53,0.12)',
  },
  'cpu-z': {
    name: 'CPU-Z (CPU Info)', version: 'Latest',
    desc: 'Detailed CPU & mainboard info', descAr: 'معلومات تفصيلية للمعالج واللوحة',
    icon: 'ti-cpu-2', iconColor: '#2D6CDF', iconBg: 'rgba(45,108,223,0.12)',
  },
  'hwmonitor': {
    name: 'HWMonitor', version: 'Latest',
    desc: 'Temps, voltages & fan speeds', descAr: 'الحرارة والفولتية وسرعة المراوح',
    icon: 'ti-activity', iconColor: '#E53935', iconBg: 'rgba(229,57,53,0.12)',
  },
  'coretemp': {
    name: 'Core Temp', version: 'Latest',
    desc: 'Per-core CPU temperature', descAr: 'مراقبة حرارة نوى المعالج',
    icon: 'ti-temperature', iconColor: '#FF7043', iconBg: 'rgba(255,112,67,0.12)',
  },
  'msiafterburner': {
    name: 'MSI Afterburner', version: 'Latest',
    desc: 'GPU overclock & monitoring', descAr: 'كسر سرعة ومراقبة كرت الشاشة',
    icon: 'ti-gauge', iconColor: '#D32F2F', iconBg: 'rgba(211,47,47,0.12)',
  },
  'speccy': {
    name: 'Speccy', version: 'Latest',
    desc: 'Quick system specs overview', descAr: 'نظرة سريعة على مواصفات النظام',
    icon: 'ti-device-desktop', iconColor: '#607D8B', iconBg: 'rgba(96,125,139,0.12)',
  },
  'pc-monitor': {
    name: 'PC Monitor', version: 'Latest',
    desc: 'Live hardware monitoring overlay', descAr: 'مراقبة العتاد الحية',
    icon: 'ti-dashboard', iconColor: '#29B6F6', iconBg: 'rgba(41,182,246,0.12)',
  },
  'battery-info': {
    name: 'Battery Info', version: 'Portable',
    desc: 'Laptop battery health & wear', descAr: 'صحة واستهلاك بطارية اللابتوب',
    icon: 'ti-battery', iconColor: '#66BB6A', iconBg: 'rgba(102,187,106,0.12)',
  },

  // ════════════════════════ TWEAKING TOOLS ═════════════════════════
  'sysinternals': {
    name: 'Sysinternals Suite', version: 'Latest',
    desc: 'Microsoft advanced system tools', descAr: 'أدوات نظام متقدمة من مايكروسوفت',
    icon: 'ti-tools', iconColor: '#2D8CFF', iconBg: 'rgba(45,140,255,0.12)',
  },
  'win10-debloater': {
    name: 'Windows 10/11 Debloater', version: 'Script',
    desc: 'Removes pre-installed bloatware', descAr: 'إزالة البرامج غير المرغوبة',
    icon: 'ti-adjustments', iconColor: '#B870D0', iconBg: 'rgba(160,80,180,0.12)',
  },
  'privacy-dashboard': {
    name: 'Win Privacy Dashboard', version: 'Latest',
    desc: 'Tighten Windows privacy settings', descAr: 'تعزيز إعدادات خصوصية ويندوز',
    icon: 'ti-shield-lock', iconColor: '#B870D0', iconBg: 'rgba(160,80,180,0.12)',
  },
  'geekuninstaller': {
    name: 'GeekUninstaller', version: 'Latest',
    desc: 'Fast thorough app uninstaller', descAr: 'إلغاء تثبيت سريع وكامل',
    icon: 'ti-trash', iconColor: '#43A047', iconBg: 'rgba(67,160,71,0.12)',
  },
  'bulk-crap-uninstaller': {
    name: 'Bulk Crap Uninstaller', version: 'Latest',
    desc: 'Remove many programs at once', descAr: 'إزالة عدة برامج دفعة واحدة',
    icon: 'ti-trash-x', iconColor: '#E53935', iconBg: 'rgba(229,57,53,0.12)',
  },
  'recuva': {
    name: 'Recuva', version: 'Latest',
    desc: 'Restore accidentally deleted files', descAr: 'استعادة الملفات المحذوفة',
    icon: 'ti-folder-open', iconColor: '#3EC87A', iconBg: 'rgba(30,180,100,0.12)',
  },
  'ccleaner': {
    name: 'CCleaner', version: 'Latest',
    desc: 'Cleans junk & frees disk space', descAr: 'تنظيف الملفات المؤقتة وتحرير المساحة',
    icon: 'ti-eraser', iconColor: '#3EC87A', iconBg: 'rgba(30,180,100,0.12)',
  },
  'bleachbit': {
    name: 'BleachBit', version: 'Latest',
    desc: 'Open-source disk cleaner', descAr: 'منظف قرص مفتوح المصدر',
    icon: 'ti-trash', iconColor: '#F44336', iconBg: 'rgba(244,67,54,0.12)',
  },

  // ════════════════════════════ UTILITIES ══════════════════════════
  'everything': {
    name: 'Everything', version: 'Latest',
    desc: 'Instant file search', descAr: 'بحث فوري عن الملفات',
    icon: 'ti-search', iconColor: '#FBC02D', iconBg: 'rgba(251,192,45,0.12)',
  },
  'sharex': {
    name: 'ShareX', version: 'Latest',
    desc: 'Screenshot & screen recorder', descAr: 'التقاط الشاشة وتسجيلها',
    icon: 'ti-screenshot', iconColor: '#E5392F', iconBg: 'rgba(229,57,47,0.12)',
  },
  'greenshot': {
    name: 'Greenshot', version: 'Latest',
    desc: 'Quick screenshot & annotate', descAr: 'لقطة شاشة سريعة مع تعليق',
    icon: 'ti-camera', iconColor: '#3EC87A', iconBg: 'rgba(62,200,122,0.12)',
  },
  'screentogif': {
    name: 'ScreenToGif', version: 'Latest',
    desc: 'Record screen as GIF/video', descAr: 'تسجيل الشاشة كصورة متحركة',
    icon: 'ti-video', iconColor: '#00A4EF', iconBg: 'rgba(0,164,239,0.12)',
  },
  'windows-terminal': {
    name: 'Windows Terminal', version: 'Latest',
    desc: 'Modern multi-tab terminal', descAr: 'طرفية حديثة متعددة الألسنة',
    icon: 'ti-terminal-2', iconColor: '#4A9EE8', iconBg: 'rgba(74,158,232,0.12)',
  },
  'sumatrapdf': {
    name: 'SumatraPDF', version: 'Latest',
    desc: 'Lightweight PDF & eBook reader', descAr: 'قارئ PDF وكتب خفيف',
    icon: 'ti-book-2', iconColor: '#E0A030', iconBg: 'rgba(224,160,48,0.12)',
  },
  'launchy': {
    name: 'Launchy', version: 'Latest',
    desc: 'Keystroke app launcher', descAr: 'مشغّل تطبيقات بالاختصارات',
    icon: 'ti-rocket', iconColor: '#43A047', iconBg: 'rgba(67,160,71,0.12)',
  },
  'teracopy': {
    name: 'TeraCopy', version: 'Latest',
    desc: 'Faster, safer file copying', descAr: 'نسخ ملفات أسرع وأكثر أماناً',
    icon: 'ti-copy', iconColor: '#FFB300', iconBg: 'rgba(255,179,0,0.12)',
  },
  'imgburn': {
    name: 'ImgBurn', version: 'Latest',
    desc: 'Burn & create ISO disc images', descAr: 'حرق وإنشاء صور أقراص ISO',
    icon: 'ti-disc', iconColor: '#FF9800', iconBg: 'rgba(255,152,0,0.12)',
  },
  'cdburnerxp': {
    name: 'AnyBurn', version: 'Latest',
    desc: 'Lightweight CD/DVD/Blu-ray burner', descAr: 'حارق أقراص CD/DVD/Blu-ray خفيف',
    icon: 'ti-disc', iconColor: '#E67E22', iconBg: 'rgba(230,126,34,0.12)',
  },
  'windirstat': {
    name: 'WinDirStat', version: 'Latest',
    desc: 'Visualize disk space usage', descAr: 'عرض استخدام مساحة القرص بصرياً',
    icon: 'ti-chart-pie', iconColor: '#00897B', iconBg: 'rgba(0,137,123,0.12)',
  },
  'glary': {
    name: 'Glary Utilities', version: 'Latest',
    desc: 'All-in-one system cleaner', descAr: 'منظف نظام شامل',
    icon: 'ti-sparkles', iconColor: '#1565C0', iconBg: 'rgba(21,101,192,0.12)',
  },
  'tightvnc': {
    name: 'TightVNC', version: 'Latest',
    desc: 'Free remote control software', descAr: 'برنامج تحكم عن بعد مجاني',
    icon: 'ti-device-desktop-analytics', iconColor: '#009688', iconBg: 'rgba(0,150,136,0.12)',
  },

  // ════════════════════════════ COMPRESSION ════════════════════════
  '7zip': {
    name: '7-Zip', version: 'Latest',
    desc: 'High-ratio open-source archiver', descAr: 'برنامج ضغط مفتوح المصدر قوي',
    icon: 'ti-file-zip', iconColor: '#3EC87A', iconBg: 'rgba(30,180,100,0.12)',
  },
  'peazip': {
    name: 'PeaZip', version: 'Latest',
    desc: 'Free archiver, 200+ formats', descAr: 'برنامج ضغط مجاني يدعم 200+ صيغة',
    icon: 'ti-archive', iconColor: '#FBC02D', iconBg: 'rgba(251,192,45,0.12)',
  },
  'winrar': {
    name: 'WinRAR', version: 'Latest',
    desc: 'Popular RAR/ZIP archiver', descAr: 'برنامج ضغط RAR/ZIP الشهير',
    icon: 'ti-file-zip', iconColor: '#8A4FFF', iconBg: 'rgba(120,60,240,0.12)',
  },
  'bandizip': {
    name: 'Bandizip', version: 'Latest',
    desc: 'Fast multi-format archiver', descAr: 'برنامج ضغط سريع متعدد الصيغ',
    icon: 'ti-file-zip', iconColor: '#2D8CFF', iconBg: 'rgba(45,140,255,0.12)',
  },

  // ═══════════════════════════ SECURITY ════════════════════════════
  'avira': {
    name: 'Avira Free Antivirus', version: 'Latest',
    desc: 'Lightweight virus protection', descAr: 'حماية خفيفة من الفيروسات',
    icon: 'ti-umbrella', iconColor: '#D7242A', iconBg: 'rgba(215,36,42,0.12)',
  },

  // ════════════════════════════ MEDIA ══════════════════════════════
  'mpc-hc': {
    name: 'MPC-HC', version: 'Latest',
    desc: 'Lightweight classic media player', descAr: 'مشغّل وسائط كلاسيكي خفيف',
    icon: 'ti-player-play', iconColor: '#4A9EE8', iconBg: 'rgba(74,158,232,0.12)',
  },
  'potplayer': {
    name: 'PotPlayer', version: 'Latest',
    desc: 'Feature-rich video player', descAr: 'مشغّل فيديو غني بالمزايا',
    icon: 'ti-player-play', iconColor: '#FFC107', iconBg: 'rgba(255,193,7,0.12)',
  },
  'musicbee': {
    name: 'MusicBee', version: 'Latest',
    desc: 'Music manager & player', descAr: 'مدير ومشغّل موسيقى',
    icon: 'ti-music', iconColor: '#E91E63', iconBg: 'rgba(233,30,99,0.12)',
  },
  'obs-studio': {
    name: 'OBS Studio', version: 'Latest',
    desc: 'Stream & record your screen', descAr: 'بث وتسجيل الشاشة',
    icon: 'ti-broadcast', iconColor: '#7A7A85', iconBg: 'rgba(120,120,130,0.16)',
  },
  'handbrake': {
    name: 'HandBrake', version: 'Latest',
    desc: 'Convert & compress video files', descAr: 'تحويل وضغط ملفات الفيديو',
    icon: 'ti-movie', iconColor: '#F5871F', iconBg: 'rgba(245,135,31,0.12)',
  },
  'paint.net': {
    name: 'Paint.NET', version: 'Latest',
    desc: 'Easy image & photo editor', descAr: 'محرر صور سهل',
    icon: 'ti-palette', iconColor: '#4AA3DF', iconBg: 'rgba(74,163,223,0.12)',
  },
  'blender': {
    name: 'Blender', version: 'Latest',
    desc: '3D modeling, animation & render', descAr: 'نمذجة وتحريك وعرض ثلاثي الأبعاد',
    icon: 'ti-3d-cube-sphere', iconColor: '#E07A30', iconBg: 'rgba(220,120,40,0.12)',
  },
  'irfanview': {
    name: 'IrfanView', version: 'Latest',
    desc: 'Fast image viewer & converter', descAr: 'عارض ومحوّل صور سريع',
    icon: 'ti-photo', iconColor: '#E53935', iconBg: 'rgba(229,57,53,0.12)',
  },
};

// Bilingual section titles inlined to avoid bloating strings.js.
const T = (en, ar) => ({ en, ar });

export const LAYOUT = {
  drivers: [
    { title: T('Recommended Drivers', 'المشغّلات الموصى بها'),
      ids: ['driver-booster', 'nvidia-app', 'intel-driver', 'snappy-driver'] },
    { title: T('Activation', 'التفعيل'),
      ids: ['activate-windows', 'activate-office', 'activate-idm'] },
  ],

  browsers: [
    { title: T('Browsers', 'المتصفحات'),
      ids: ['chrome', 'firefox', 'opera', 'brave'] },
    { title: T('Download Managers', 'مديرو التحميل'),
      ids: ['fdm', 'eagleget', 'transmission', 'aria2', 'yt-dlp'] },
    { title: T('Remote & Cloud', 'التحكم عن بعد والسحابة'),
      ids: ['anydesk', 'teamviewer', 'rustdesk', 'parsec', 'google-drive', 'dropbox', 'megasync', 'nextcloud'] },
    { title: T('Messaging & Communication', 'المراسلة والتواصل'),
      ids: ['telegram', 'discord', 'zoom', 'slack', 'trillian'] },
  ],

  testing: [
    { title: T('Stress & Benchmark', 'الإجهاد وقياس الأداء'),
      ids: ['prime95'] },
    { title: T('Hardware Info', 'معلومات العتاد'),
      ids: ['cpu-z', 'hwmonitor', 'coretemp', 'msiafterburner', 'speccy', 'pc-monitor', 'battery-info'] },
  ],

  tweaks: [
    { title: T('System Tools', 'أدوات النظام'),
      ids: ['sysinternals', 'win10-debloater', 'privacy-dashboard'] },
    { title: T('Uninstallers', 'إلغاء التثبيت'),
      ids: ['geekuninstaller', 'bulk-crap-uninstaller'] },
    { title: T('Recovery', 'الاسترداد'),
      ids: ['recuva'] },
    { title: T('Cleanup', 'التنظيف'),
      ids: ['ccleaner', 'bleachbit'] },
  ],

  utilities: [
    { title: T('General Utilities', 'أدوات عامة'),
      ids: ['everything', 'sharex', 'greenshot', 'screentogif', 'windows-terminal', 'sumatrapdf', 'launchy', 'teracopy', 'imgburn', 'cdburnerxp', 'windirstat', 'glary', 'tightvnc'] },
    { title: T('Compression', 'الضغط والأرشفة'),
      ids: ['7zip', 'peazip', 'winrar', 'bandizip'] },
    { title: T('Security & Antivirus', 'الأمان ومكافحة الفيروسات'),
      ids: ['avira'] },
  ],

  media: [
    { title: T('Media Players', 'مشغّلات الوسائط'),
      ids: ['mpc-hc', 'potplayer', 'musicbee'] },
    { title: T('Audio & Video Tools', 'أدوات الصوت والفيديو'),
      ids: ['obs-studio', 'handbrake'] },
    { title: T('Design & Photo', 'التصميم والصور'),
      ids: ['paint.net', 'blender', 'irfanview'] },
  ],
};
