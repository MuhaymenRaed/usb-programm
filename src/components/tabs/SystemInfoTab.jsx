import React, { useEffect, useState } from 'react';
import { useLang } from '../../context/LangContext.jsx';

// Maps GPU vendor → appId used by the install pipeline. NVIDIA/AMD have no
// stable standalone installer URL, so they use Driver Booster (covers every
// GPU); Intel uses its official Driver & Support Assistant.
const DRIVER_APP_IDS = {
  nvidia: { appId: 'driver-booster', label: 'Driver Booster' },
  amd:    { appId: 'driver-booster', label: 'Driver Booster' },
  intel:  { appId: 'intel-driver',   label: 'Intel Driver & Support' },
};

export default function SystemInfoTab() {
  const { t, lang } = useLang();
  const [info,    setInfo]    = useState(null);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState(null);

  useEffect(() => {
    if (!window.serviceFlash?.getSystemInfo) {
      setError('System info API not available.');
      setLoading(false);
      return;
    }
    window.serviceFlash.getSystemInfo().then(res => {
      if (res.ok) {
        setInfo(res.data);
      } else {
        setError(res.error || 'Failed to read hardware info.');
      }
    }).catch(err => {
      setError(err.message);
    }).finally(() => {
      setLoading(false);
    });
  }, []);

  const downloadDriver = (vendor) => {
    const entry = DRIVER_APP_IDS[vendor];
    if (entry) window.serviceFlash?.downloadAndInstall(entry.appId, entry.label);
  };

  if (loading) return <SysInfoSkeleton />;
  if (error)   return <SysInfoError   message={error} lang={lang} />;

  const { cpu, gpus, ram, disks, system, board, os, bios } = info;
  const systemLabel = [system.manufacturer, system.model].filter(Boolean).join(' ') || '—';

  return (
    <div className="sysinfo">

      {/* ── System banner ─────────────────────────────────────────── */}
      <div className="sysinfo-banner">
        <div className="sysinfo-banner__left">
          <div className="sysinfo-banner__icon">
            <i className="ti ti-device-desktop-analytics" />
          </div>
          <div>
            <div className="sysinfo-banner__model">{systemLabel}</div>
            <div className="sysinfo-banner__sub">
              {os.name} · {os.arch}
              {os.build ? ` · Build ${os.build}` : ''}
            </div>
          </div>
        </div>
        {bios.version && (
          <div className="sysinfo-banner__bios">
            BIOS {bios.version}
          </div>
        )}
      </div>

      {/* ── Main grid ─────────────────────────────────────────────── */}
      <div className="sysinfo-grid">

        {/* CPU */}
        <InfoCard icon="ti-cpu" label={lang === 'ar' ? 'المعالج' : 'Processor'} accent="blue">
          <InfoRow label={lang === 'ar' ? 'الاسم' : 'Name'} value={cpu.name} bold />
          <InfoRow
            label={lang === 'ar' ? 'النوى' : 'Cores'}
            value={`${cpu.cores} ${lang === 'ar' ? 'نواة' : 'cores'} · ${cpu.threads} ${lang === 'ar' ? 'خيط' : 'threads'}`}
          />
          {cpu.maxSpeedGhz && (
            <InfoRow label={lang === 'ar' ? 'السرعة' : 'Max Speed'} value={`${cpu.maxSpeedGhz} GHz`} />
          )}
          {cpu.manufacturer && (
            <InfoRow label={lang === 'ar' ? 'الصانع' : 'Vendor'} value={cpu.manufacturer} />
          )}
        </InfoCard>

        {/* RAM */}
        <InfoCard icon="ti-database" label={lang === 'ar' ? 'الذاكرة' : 'Memory'} accent="purple">
          <InfoRow label={lang === 'ar' ? 'المجموع' : 'Total'} value={`${ram.totalGB} GB`} bold />
          {ram.slots.length > 0 && (
            <InfoRow
              label={lang === 'ar' ? 'المنافذ' : 'Slots'}
              value={`${ram.slots.length} × ${ram.slots[0]?.capacityGB} GB`}
            />
          )}
          {ram.slots[0]?.speedMhz && (
            <InfoRow label={lang === 'ar' ? 'السرعة' : 'Speed'} value={`${ram.slots[0].speedMhz} MHz`} />
          )}
        </InfoCard>

        {/* GPU(s) — one card per GPU, spans full width if only one */}
        {gpus.length === 0 && (
          <InfoCard icon="ti-device-tv" label={lang === 'ar' ? 'المعالج الرسومي' : 'Graphics'} accent="green">
            <InfoRow label="" value={lang === 'ar' ? 'لم يُكتشف GPU' : 'No GPU detected'} />
          </InfoCard>
        )}
        {gpus.map((gpu, i) => (
          <InfoCard
            key={i}
            icon="ti-device-tv"
            label={lang === 'ar' ? 'المعالج الرسومي' : 'Graphics'}
            accent="green"
            action={
              DRIVER_APP_IDS[gpu.vendor] ? (
                <button
                  className="sysinfo-driver-btn"
                  onClick={() => downloadDriver(gpu.vendor)}
                  title={`Install ${DRIVER_APP_IDS[gpu.vendor].label}`}
                >
                  <i className="ti ti-download" />
                  {lang === 'ar' ? 'تحميل المشغّل' : 'Install Driver'}
                </button>
              ) : null
            }
          >
            <InfoRow label={lang === 'ar' ? 'الاسم' : 'Name'} value={gpu.name} bold />
            {gpu.vramGB && (
              <InfoRow label="VRAM" value={`${gpu.vramGB} GB`} />
            )}
            <InfoRow label={lang === 'ar' ? 'المشغّل' : 'Driver'} value={gpu.driverVersion} />
            {gpu.resolution && (
              <InfoRow label={lang === 'ar' ? 'الدقة' : 'Resolution'} value={gpu.resolution} />
            )}
          </InfoCard>
        ))}

        {/* Storage */}
        <InfoCard icon="ti-device-floppy" label={lang === 'ar' ? 'التخزين' : 'Storage'} accent="amber">
          {disks.length === 0 && (
            <InfoRow label="" value={lang === 'ar' ? 'لا توجد أقراص' : 'No drives detected'} />
          )}
          {disks.map((d, i) => (
            <InfoRow
              key={i}
              label={d.type}
              value={`${d.model}  ·  ${d.sizeGB} GB`}
            />
          ))}
        </InfoCard>

        {/* Motherboard */}
        <InfoCard icon="ti-circuit-board" label={lang === 'ar' ? 'اللوحة الأم' : 'Motherboard'} accent="amber">
          {board.manufacturer && (
            <InfoRow label={lang === 'ar' ? 'الصانع' : 'Maker'} value={board.manufacturer} bold />
          )}
          {board.product && (
            <InfoRow label={lang === 'ar' ? 'الموديل' : 'Model'} value={board.product} />
          )}
          {board.version && board.version !== 'None' && (
            <InfoRow label={lang === 'ar' ? 'الإصدار' : 'Rev.'} value={board.version} />
          )}
          {!board.manufacturer && !board.product && (
            <InfoRow label="" value={lang === 'ar' ? 'غير متاح' : 'Not available'} />
          )}
        </InfoCard>

        {/* Operating System */}
        <InfoCard icon="ti-brand-windows" label={lang === 'ar' ? 'نظام التشغيل' : 'Operating System'} accent="blue">
          <InfoRow label={lang === 'ar' ? 'النظام' : 'Name'} value={os.name} bold />
          {os.version && (
            <InfoRow label={lang === 'ar' ? 'الإصدار' : 'Version'} value={os.version} />
          )}
          {os.build && (
            <InfoRow label={lang === 'ar' ? 'البنية' : 'Build'} value={os.build} />
          )}
          {os.arch && (
            <InfoRow label={lang === 'ar' ? 'المعمارية' : 'Arch'} value={os.arch} />
          )}
        </InfoCard>

      </div>
    </div>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────

function InfoCard({ icon, label, accent = 'amber', children, action }) {
  return (
    <div className={`sysinfo-card sysinfo-card--${accent}`}>
      <div className="sysinfo-card__header">
        <div className="sysinfo-card__icon">
          <i className={`ti ${icon}`} aria-hidden="true" />
        </div>
        <span className="sysinfo-card__label">{label}</span>
        {action && <div className="sysinfo-card__action">{action}</div>}
      </div>
      <div className="sysinfo-card__body">
        {children}
      </div>
    </div>
  );
}

function InfoRow({ label, value, bold }) {
  if (!value && value !== 0) return null;
  return (
    <div className="sysinfo-row">
      {label && <span className="sysinfo-row__label">{label}</span>}
      <span className={`sysinfo-row__value${bold ? ' sysinfo-row__value--bold' : ''}`}>
        {value}
      </span>
    </div>
  );
}

function SysInfoSkeleton() {
  return (
    <div className="sysinfo">
      <div className="sysinfo-banner sysinfo-banner--loading">
        <div className="skeleton skeleton--banner" />
      </div>
      <div className="sysinfo-grid">
        {[1, 2, 3, 4, 5, 6].map(n => (
          <div key={n} className="sysinfo-card">
            <div className="skeleton skeleton--title" />
            <div className="skeleton skeleton--line" />
            <div className="skeleton skeleton--line skeleton--short" />
            <div className="skeleton skeleton--line" />
          </div>
        ))}
      </div>
    </div>
  );
}

function SysInfoError({ message, lang }) {
  return (
    <div className="sysinfo-error">
      <i className="ti ti-alert-circle" />
      <p>{lang === 'ar' ? 'تعذّر قراءة معلومات الجهاز' : 'Could not read hardware info'}</p>
      <span>{message}</span>
    </div>
  );
}
