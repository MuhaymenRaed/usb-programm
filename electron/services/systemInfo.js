const { execFile } = require('child_process');
const os = require('os');

// Single PowerShell pass — all CIM queries in one process invocation
const PS_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
$cpu   = Get-CimInstance Win32_Processor   | Select-Object -First 1 Name,Manufacturer,NumberOfCores,NumberOfLogicalProcessors,MaxClockSpeed
$gpus  = @(Get-CimInstance Win32_VideoController | Select-Object Name,DriverVersion,AdapterRAM,CurrentHorizontalResolution,CurrentVerticalResolution)
$ram   = @(Get-CimInstance Win32_PhysicalMemory  | Select-Object Capacity,Speed,Manufacturer,PartNumber,DeviceLocator)
$ramTotal = (Get-CimInstance Win32_ComputerSystem | Select-Object -ExpandProperty TotalPhysicalMemory)
$disks = @(Get-CimInstance Win32_DiskDrive | Select-Object Model,Size,InterfaceType,MediaType)
$sys   = Get-CimInstance Win32_ComputerSystem  | Select-Object -First 1 Manufacturer,Model
$osObj = Get-CimInstance Win32_OperatingSystem | Select-Object Caption,Version,BuildNumber,OSArchitecture
$board = Get-CimInstance Win32_BaseBoard       | Select-Object -First 1 Manufacturer,Product,Version
$bios  = Get-CimInstance Win32_BIOS            | Select-Object -First 1 SMBIOSBIOSVersion,ReleaseDate
[PSCustomObject]@{ cpu=$cpu; gpus=$gpus; ram=$ram; ramTotal=$ramTotal; disks=$disks; system=$sys; os=$osObj; board=$board; bios=$bios } | ConvertTo-Json -Depth 4 -Compress
`.trim();

/**
 * Queries the local machine for hardware information using PowerShell CIM.
 * Falls back to Node's os module if PowerShell is unavailable.
 *
 * @returns {Promise<SystemInfo>}
 */
async function getSystemInfo() {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS_SCRIPT],
      // windowsHide: the installed app has no console of its own, so without it
      // Windows opens a black PowerShell window every time this page is shown.
      { timeout: 18000, maxBuffer: 1024 * 512, windowsHide: true },
      (err, stdout) => {
        if (err || !stdout?.trim()) {
          console.warn('[systemInfo] PowerShell query failed, using os fallback:', err?.message);
          return resolve(buildFallback());
        }
        try {
          resolve(normalize(JSON.parse(stdout.trim())));
        } catch (parseErr) {
          console.warn('[systemInfo] JSON parse failed:', parseErr.message);
          resolve(buildFallback());
        }
      }
    );
  });
}

// ── Normalisation ─────────────────────────────────────────────────────────────

function normalize(raw) {
  // CPU
  const c = raw.cpu || {};
  const cpu = {
    name:       clean(c.Name)        || 'Unknown CPU',
    manufacturer: clean(c.Manufacturer) || '',
    cores:      c.NumberOfCores      || '?',
    threads:    c.NumberOfLogicalProcessors || '?',
    maxSpeedGhz: c.MaxClockSpeed ? (c.MaxClockSpeed / 1000).toFixed(1) : null,
  };

  // GPU — can be single object or array
  const gpuArr = toArray(raw.gpus).filter(g => g?.Name);
  const gpus = gpuArr.map(g => ({
    name:          clean(g.Name),
    driverVersion: clean(g.DriverVersion) || 'Unknown',
    vramGB:        g.AdapterRAM > 0 ? (g.AdapterRAM / 1073741824).toFixed(1) : null,
    resolution:    (g.CurrentHorizontalResolution && g.CurrentVerticalResolution)
                     ? `${g.CurrentHorizontalResolution}×${g.CurrentVerticalResolution}`
                     : null,
    vendor:        detectGpuVendor(g.Name),
  }));

  // RAM
  const slots = toArray(raw.ram).filter(s => s?.Capacity > 0).map(s => ({
    capacityGB: (s.Capacity / 1073741824).toFixed(0),
    speedMhz:   s.Speed || null,
    slot:       clean(s.DeviceLocator),
    part:       clean(s.PartNumber),
  }));
  const ram = {
    totalGB: raw.ramTotal > 0 ? (raw.ramTotal / 1073741824).toFixed(1) : '?',
    slots,
  };

  // Disks
  const disks = toArray(raw.disks).filter(d => d?.Model).map(d => ({
    model:     clean(d.Model),
    sizeGB:    d.Size > 0 ? (d.Size / 1073741824).toFixed(0) : '?',
    type:      detectDiskType(d.Model, d.InterfaceType),
    interface: clean(d.InterfaceType) || 'Unknown',
  }));

  // System
  const sys   = raw.system || {};
  const board = raw.board  || {};
  const osRaw = raw.os     || {};
  const bios  = raw.bios   || {};

  return {
    cpu,
    gpus,
    ram,
    disks,
    system: {
      manufacturer: clean(sys.Manufacturer) || '',
      model:        clean(sys.Model) || '',
    },
    board: {
      manufacturer: clean(board.Manufacturer) || '',
      product:      clean(board.Product) || '',
      version:      clean(board.Version) || '',
    },
    os: {
      name:  clean(osRaw.Caption) || 'Windows',
      version: clean(osRaw.Version) || '',
      build: clean(osRaw.BuildNumber) || '',
      arch:  clean(osRaw.OSArchitecture) || '',
    },
    bios: {
      version: clean(bios.SMBIOSBIOSVersion) || '',
    },
  };
}

function detectGpuVendor(name = '') {
  const n = name.toLowerCase();
  if (n.includes('nvidia') || n.includes('geforce') || n.includes('quadro') || n.includes('rtx') || n.includes('gtx')) return 'nvidia';
  if (n.includes('amd') || n.includes('radeon') || n.includes('rx ') || n.includes('vega')) return 'amd';
  if (n.includes('intel') || n.includes('iris') || n.includes('uhd') || n.includes('hd graphics') || n.includes('arc')) return 'intel';
  return 'unknown';
}

function detectDiskType(model = '', iface = '') {
  const m = model.toLowerCase();
  const i = (iface || '').toLowerCase();
  if (i.includes('nvme') || m.includes('nvme')) return 'NVMe SSD';
  if (m.includes('ssd') || m.includes('solid')) return 'SATA SSD';
  if (i.includes('scsi') && !m.includes('cd') && !m.includes('dvd')) return 'SATA SSD';
  return 'HDD';
}

// ── Fallback (when PowerShell is unavailable) ─────────────────────────────────

function buildFallback() {
  const cpus = os.cpus();
  return {
    cpu: {
      name: cpus[0]?.model || 'Unknown CPU',
      manufacturer: '',
      cores: cpus.length,
      threads: cpus.length,
      maxSpeedGhz: cpus[0]?.speed ? (cpus[0].speed / 1000).toFixed(1) : null,
    },
    gpus: [],
    ram: { totalGB: (os.totalmem() / 1073741824).toFixed(1), slots: [] },
    disks: [],
    system: { manufacturer: '', model: '' },
    board: { manufacturer: '', product: '', version: '' },
    os: {
      name: `Windows ${os.release()}`,
      version: os.release(),
      build: '',
      arch: os.arch(),
    },
    bios: { version: '' },
  };
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const toArray = v => (Array.isArray(v) ? v : v != null ? [v] : []);
const clean   = s => (typeof s === 'string' ? s.trim().replace(/\s+/g, ' ') || null : null);

module.exports = { getSystemInfo };
