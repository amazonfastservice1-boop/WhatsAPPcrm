import React, { useState, useMemo, useEffect } from 'react';
import * as XLSX from 'xlsx';
import {
  X,
  Download,
  FileSpreadsheet,
  FileText,
  Calendar,
  Filter,
  CheckCircle2,
  Users,
  Sparkles,
  Check
} from 'lucide-react';
import {
  formatChannelDisplayName,
  parseLeadDate,
  getLeadFirstDate,
  isLeadToday,
  isLeadYesterday,
  isLeadWithinDays
} from '../utils/leadFilters';
import { AMAZFAST_SERVICES, getServiceMeta } from '../data/servicesList';

const STATUS_OPTIONS = [
  { id: 'New Lead', label: 'New Lead', sub: 'Naye Customers', dot: 'bg-amber-400', activeCls: 'bg-amber-50 border-amber-400 text-amber-900' },
  { id: 'Contacted', label: 'Contacted', sub: 'Rabta Hua', dot: 'bg-blue-500', activeCls: 'bg-blue-50 border-blue-400 text-blue-900' },
  { id: 'Qualified', label: 'Qualified', sub: 'Quality Leads', dot: 'bg-purple-500', activeCls: 'bg-purple-50 border-purple-400 text-purple-900' },
  { id: 'Proposal Sent', label: 'Proposal Sent', sub: 'Offer Bheji', dot: 'bg-orange-500', activeCls: 'bg-orange-50 border-orange-400 text-orange-900' },
  { id: 'Deal Won', label: 'Deal Won', sub: 'Closed Deals', dot: 'bg-emerald-500', activeCls: 'bg-emerald-50 border-emerald-400 text-emerald-900' },
  { id: 'Lost', label: 'Unqualified / Lost', sub: 'Disqualified', dot: 'bg-rose-500', activeCls: 'bg-rose-50 border-rose-400 text-rose-900' },
  { id: 'Follow-up', label: 'Follow-up', sub: 'Tag / Reminder', dot: 'bg-cyan-500', activeCls: 'bg-cyan-50 border-cyan-400 text-cyan-900' },
  { id: 'Meeting', label: 'Meeting', sub: 'Call / Zoom', dot: 'bg-sky-500', activeCls: 'bg-sky-50 border-sky-400 text-sky-900' },
  { id: 'No Response', label: 'No Response', sub: 'Jawab Nahi', dot: 'bg-slate-500', activeCls: 'bg-slate-100 border-slate-400 text-slate-900' },
];

const PERIOD_OPTIONS = [
  { id: 'today', label: 'Aaj (Today)', icon: '⚡' },
  { id: 'yesterday', label: 'Kal (Yesterday)', icon: '⏪' },
  { id: 'week', label: 'Is Hafte (7 Days)', icon: '🗓️' },
  { id: 'month', label: 'Is Mahine (30 Days)', icon: '📊' },
  { id: 'specific_month', label: 'Specific Month', icon: '📆' },
  { id: 'custom_range', label: 'Custom Dates', icon: '🎯' },
  { id: 'all', label: 'Saara Data (All)', icon: '🌐' },
];

function getStageCategory(stage) {
  const s = String(stage || '').toLowerCase();
  if (s.includes('lost') || s.includes('unqualif') || s.includes('reject')) return 'Lost';
  if (s.includes('propos')) return 'Proposal Sent';
  if (s.includes('qualif')) return 'Qualified';
  if (s.includes('won') || s.includes('closed')) return 'Deal Won';
  if (s.includes('contact')) return 'Contacted';
  return 'New Lead';
}

function formatDateReadable(rawVal) {
  const d = parseLeadDate(rawVal);
  if (!d) return '';
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function csvEscape(val) {
  const str = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export default function ExportLeadsModal({
  isOpen,
  onClose,
  leads = [],
  channels = [],
  selectedChannel = 'all',
  currentUser = null,
}) {
  const todayStr = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, []);

  const currentMonthStr = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }, []);

  const [period, setPeriod] = useState('week');
  const [specificMonth, setSpecificMonth] = useState(currentMonthStr);
  const [startDate, setStartDate] = useState(todayStr);
  const [endDate, setEndDate] = useState(todayStr);
  const [selectedStatuses, setSelectedStatuses] = useState([]); // empty = All Statuses
  const [channelFilter, setChannelFilter] = useState(selectedChannel || 'all');
  const [serviceFilter, setServiceFilter] = useState('all');
  const [exportFormat, setExportFormat] = useState('xlsx'); // 'xlsx' | 'csv'
  const [includeStatusActivityInPeriod, setIncludeStatusActivityInPeriod] = useState(true);
  const [downloadSuccess, setDownloadSuccess] = useState(null);

  // Sync default channel when modal opens
  useEffect(() => {
    if (isOpen) {
      setChannelFilter(selectedChannel || 'all');
      setDownloadSuccess(null);
    }
  }, [isOpen, selectedChannel]);

  const channelLookup = useMemo(() => {
    const map = {};
    channels.forEach((ch) => {
      if (ch.id !== 'all') {
        map[ch.id] = formatChannelDisplayName(ch);
      }
    });
    return map;
  }, [channels]);

  const toggleStatus = (statusId) => {
    setSelectedStatuses((prev) =>
      prev.includes(statusId) ? prev.filter((s) => s !== statusId) : [...prev, statusId]
    );
  };

  const matchesDateInPeriod = (dateObj) => {
    if (!dateObj) return false;
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

    if (period === 'all') return true;
    if (period === 'today') return dateObj >= startOfToday && dateObj <= endOfToday;
    if (period === 'yesterday') {
      const yStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 0, 0, 0, 0);
      const yEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 23, 59, 59, 999);
      return dateObj >= yStart && dateObj <= yEnd;
    }
    if (period === 'week') {
      const cutoff = new Date(startOfToday);
      cutoff.setDate(cutoff.getDate() - 7);
      return dateObj >= cutoff;
    }
    if (period === 'month') {
      const cutoff = new Date(startOfToday);
      cutoff.setDate(cutoff.getDate() - 30);
      return dateObj >= cutoff;
    }
    if (period === 'specific_month' && specificMonth) {
      const [y, m] = specificMonth.split('-').map(Number);
      if (!y || !m) return false;
      const mStart = new Date(y, m - 1, 1, 0, 0, 0, 0);
      const mEnd = new Date(y, m, 0, 23, 59, 59, 999);
      return dateObj >= mStart && dateObj <= mEnd;
    }
    if (period === 'custom_range' && startDate && endDate) {
      const [sy, sm, sd] = startDate.split('-').map(Number);
      const [ey, em, ed] = endDate.split('-').map(Number);
      const rStart = new Date(sy, sm - 1, sd, 0, 0, 0, 0);
      const rEnd = new Date(ey, em - 1, ed, 23, 59, 59, 999);
      return dateObj >= rStart && dateObj <= rEnd;
    }
    return false;
  };

  const filteredLeads = useMemo(() => {
    return leads.filter((l) => {
      // 1. Channel filter
      if (channelFilter !== 'all' && l.channel !== channelFilter) {
        return false;
      }

      // 2. Service filter
      if (serviceFilter !== 'all') {
        const sm = getServiceMeta(l.serviceInterest);
        const matchService =
          (sm && (sm.id === serviceFilter || sm.shortLabel === serviceFilter)) ||
          String(l.serviceInterest || '').toLowerCase().includes(serviceFilter.toLowerCase());
        if (!matchService) return false;
      }

      // 3. Period filter
      if (period !== 'all') {
        const arrivalDate = getLeadFirstDate(l);
        const statusDate = parseLeadDate(l.statusUpdatedAt);
        const lastMsgDate = parseLeadDate(l.rawLastMessageAt || l.lastMessageAt);

        const matchesArrival = matchesDateInPeriod(arrivalDate);
        const matchesActivity =
          includeStatusActivityInPeriod &&
          (matchesDateInPeriod(statusDate) || matchesDateInPeriod(lastMsgDate));

        if (!matchesArrival && !matchesActivity) return false;
      }

      // 4. Status / Tag filter
      if (selectedStatuses.length > 0) {
        const stageCat = getStageCategory(l.stage);
        const tags = Array.isArray(l.tags) ? l.tags : [];
        const matchesAnyStatus = selectedStatuses.some((st) => {
          if (st === 'Follow-up') {
            return tags.some((t) => /follow-?up/i.test(t)) || /follow-?up/i.test(l.stage || '');
          }
          if (st === 'Meeting') {
            return tags.some((t) => /meet|zoom|call schedule/i.test(t)) || /meet/i.test(l.stage || '');
          }
          if (st === 'No Response') {
            return tags.some((t) => /no respon|no reply|ghost/i.test(t)) || /no respon/i.test(l.stage || '');
          }
          return stageCat === st;
        });
        if (!matchesAnyStatus) return false;
      }

      return true;
    });
  }, [leads, channelFilter, serviceFilter, period, specificMonth, startDate, endDate, selectedStatuses, includeStatusActivityInPeriod]);

  // Summary counts for preview & summary sheet
  const statusBreakdown = useMemo(() => {
    const counts = {
      'New Lead': 0,
      'Contacted': 0,
      'Qualified': 0,
      'Proposal Sent': 0,
      'Deal Won': 0,
      'Lost': 0,
    };
    const values = {
      'New Lead': 0,
      'Contacted': 0,
      'Qualified': 0,
      'Proposal Sent': 0,
      'Deal Won': 0,
      'Lost': 0,
    };

    filteredLeads.forEach((l) => {
      const cat = getStageCategory(l.stage);
      counts[cat] = (counts[cat] || 0) + 1;
      const val = typeof l.dealValue === 'string'
        ? parseFloat(l.dealValue.replace(/[^0-9.]/g, ''))
        : Number(l.dealValue);
      if (!isNaN(val) && val > 0) {
        values[cat] = (values[cat] || 0) + val;
      }
    });

    return { counts, values };
  }, [filteredLeads]);

  const getPeriodLabel = () => {
    if (period === 'today') return `Today_${todayStr}`;
    if (period === 'yesterday') return 'Yesterday';
    if (period === 'week') return 'Last_7_Days';
    if (period === 'month') return 'Last_30_Days';
    if (period === 'specific_month') return `Month_${specificMonth}`;
    if (period === 'custom_range') return `${startDate}_to_${endDate}`;
    return 'All_Time';
  };

  const handleDownload = () => {
    if (filteredLeads.length === 0) return;

    const statusTag = selectedStatuses.length === 0
      ? 'All_Statuses'
      : selectedStatuses.map((s) => s.replace(/\s+/g, '')).join('_');
    const fileNameBase = `AmazFast_Leads_${getPeriodLabel()}_${statusTag}`;

    const rows = filteredLeads.map((l, idx) => {
      const chDisplay = channelLookup[l.channel] || l.channelName || 'WhatsApp';
      const numericDeal = typeof l.dealValue === 'string'
        ? parseFloat(l.dealValue.replace(/[^0-9.]/g, '')) || 0
        : Number(l.dealValue) || 0;

      return {
        'Sr #': idx + 1,
        'Client Name': l.name || l.phone || 'Customer',
        'Phone Number': l.phone || '',
        'WhatsApp Line': chDisplay,
        'Status / Stage': getStageCategory(l.stage),
        'Service Interest': l.serviceInterest || 'Not Specified',
        'Tags': Array.isArray(l.tags) && l.tags.length > 0 ? l.tags.join(', ') : '',
        'Deal Value': numericDeal,
        'Currency': l.currency || 'PKR',
        'Assigned Agent': l.assignedTo || 'Unassigned',
        'First Contact Date': formatDateReadable(getLeadFirstDate(l)),
        'Last Message Date': formatDateReadable(l.rawLastMessageAt || l.lastMessageAt),
        'Status Updated Date': formatDateReadable(l.statusUpdatedAt),
        'Last Message Preview': (l.lastMessage || '').replace(/\r?\n/g, ' ').slice(0, 200),
      };
    });

    if (exportFormat === 'csv') {
      const headers = Object.keys(rows[0]);
      const csvLines = [
        headers.map(csvEscape).join(','),
        ...rows.map((r) => headers.map((h) => csvEscape(r[h])).join(',')),
      ];
      // UTF-8 BOM so Excel opens Urdu/emojis/names cleanly
      const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${fileNameBase}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setDownloadSuccess(`${fileNameBase}.csv (${rows.length} leads)`);
      return;
    }

    // Excel (.xlsx) with multiple sheets: Leads Data + Summary Report
    const wb = XLSX.utils.book_new();

    const wsLeads = XLSX.utils.json_to_sheet(rows);
    wsLeads['!cols'] = [
      { wch: 6 },   // Sr #
      { wch: 24 },  // Client Name
      { wch: 18 },  // Phone
      { wch: 24 },  // Line
      { wch: 16 },  // Status
      { wch: 26 },  // Service
      { wch: 24 },  // Tags
      { wch: 12 },  // Deal Value
      { wch: 10 },  // Currency
      { wch: 18 },  // Agent
      { wch: 22 },  // First Contact
      { wch: 22 },  // Last Msg
      { wch: 22 },  // Status Updated
      { wch: 45 },  // Preview
    ];
    XLSX.utils.book_append_sheet(wb, wsLeads, 'Leads Data');

    const summaryRows = [
      { Metric: 'Report Period', Value: getPeriodLabel().replace(/_/g, ' '), Details: '' },
      { Metric: 'Status Filter', Value: selectedStatuses.length === 0 ? 'All Statuses' : selectedStatuses.join(', '), Details: '' },
      { Metric: 'WhatsApp Line', Value: channelFilter === 'all' ? 'All Lines' : (channelLookup[channelFilter] || channelFilter), Details: '' },
      { Metric: 'Service Filter', Value: serviceFilter === 'all' ? 'All Services' : serviceFilter, Details: '' },
      { Metric: 'Total Exported Leads', Value: rows.length, Details: '' },
      { Metric: 'Exported By', Value: currentUser?.name || 'Admin', Details: new Date().toLocaleString() },
      { Metric: '', Value: '', Details: '' },
      { Metric: '--- STATUS BREAKDOWN ---', Value: 'Count', Details: 'Total Deal Value' },
      ...Object.entries(statusBreakdown.counts).map(([stageName, cnt]) => ({
        Metric: stageName,
        Value: cnt,
        Details: statusBreakdown.values[stageName] || 0,
      })),
    ];

    const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
    wsSummary['!cols'] = [{ wch: 28 }, { wch: 30 }, { wch: 24 }];
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary Report');

    XLSX.writeFile(wb, `${fileNameBase}.xlsx`);
    setDownloadSuccess(`${fileNameBase}.xlsx (${rows.length} leads)`);
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-3 sm:p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl w-full max-w-3xl max-h-[92vh] overflow-hidden shadow-2xl border border-slate-200 flex flex-col animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-700 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/15 backdrop-blur-xs flex items-center justify-center border border-white/20">
              <FileSpreadsheet className="w-5 h-5 text-white" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-extrabold tracking-tight">
                Export Leads to Excel / CSV
              </h2>
              <p className="text-[11px] text-emerald-50 font-medium">
                Week, Month ya Custom Date aur Status (Qualified, Deal Won, etc.) ke hisaab se sheet download karein
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-all"
            title="Band Karein"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1">
          {/* 1. Time Period Selector */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-emerald-600" />
                1. Waqt Chunein (Week / Month / Custom)
              </label>
              <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeStatusActivityInPeriod}
                  onChange={(e) => setIncludeStatusActivityInPeriod(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span>Active/Updated leads bhi shamil karein</span>
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {PERIOD_OPTIONS.map((opt) => {
                const active = period === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPeriod(opt.id)}
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-all text-left ${
                      active
                        ? 'bg-emerald-50 border-emerald-500 text-emerald-900 shadow-xs ring-1 ring-emerald-500/30'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span>{opt.icon}</span>
                    <span className="truncate">{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {period === 'specific_month' && (
              <div className="flex items-center gap-3 bg-emerald-50/70 border border-emerald-200 rounded-xl p-3">
                <span className="text-xs font-bold text-emerald-900">Mahina Chunein:</span>
                <input
                  type="month"
                  value={specificMonth}
                  onChange={(e) => setSpecificMonth(e.target.value)}
                  className="px-3 py-1.5 bg-white border border-emerald-300 rounded-lg text-xs font-bold text-slate-800 focus:outline-none focus:border-emerald-500"
                />
              </div>
            )}

            {period === 'custom_range' && (
              <div className="flex flex-wrap items-center gap-3 bg-emerald-50/70 border border-emerald-200 rounded-xl p-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-emerald-900">Shuru (From):</span>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="px-3 py-1.5 bg-white border border-emerald-300 rounded-lg text-xs font-bold text-slate-800 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-emerald-900">Aakhir (To):</span>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="px-3 py-1.5 bg-white border border-emerald-300 rounded-lg text-xs font-bold text-slate-800 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
            )}
          </div>

          {/* 2. Status / Qualification Filter */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-purple-600" />
                2. Client Status ke Hisaab se Filter (Multiple Select Kar Sakte Hain)
              </label>
              {selectedStatuses.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedStatuses([])}
                  className="text-[11px] font-bold text-orange-600 hover:text-orange-700 underline"
                >
                  Sab Clear Karein (All)
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSelectedStatuses([])}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                  selectedStatuses.length === 0
                    ? 'bg-slate-900 border-slate-900 text-white shadow-xs'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {selectedStatuses.length === 0 && <Check className="w-3 h-3" />}
                <span>Saare Statuses (All)</span>
              </button>

              {STATUS_OPTIONS.map((st) => {
                const isSelected = selectedStatuses.includes(st.id);
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => toggleStatus(st.id)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                      isSelected
                        ? `${st.activeCls} shadow-xs`
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full ${st.dot}`} />
                    <span>{st.label}</span>
                    {isSelected && <Check className="w-3 h-3 ml-0.5" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Channel & Service Filters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600 mb-1.5 block">
                WhatsApp Line
              </label>
              <select
                value={channelFilter}
                onChange={(e) => setChannelFilter(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-emerald-500"
              >
                <option value="all">🌐 Saare Numbers (All Channels)</option>
                {channels
                  .filter((c) => c.id !== 'all')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.flag} {formatChannelDisplayName(c)}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600 mb-1.5 block">
                Service Interest
              </label>
              <select
                value={serviceFilter}
                onChange={(e) => setServiceFilter(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-emerald-500"
              >
                <option value="all">💼 Saari Services (All Services)</option>
                {AMAZFAST_SERVICES.map((s) => (
                  <option key={s.id} value={s.shortLabel}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 4. Format Selection */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setExportFormat('xlsx')}
              className={`p-3 rounded-2xl border text-left transition-all flex items-center gap-3 ${
                exportFormat === 'xlsx'
                  ? 'bg-emerald-50 border-emerald-500 ring-1 ring-emerald-500/30'
                  : 'bg-white border-slate-200 hover:bg-slate-50'
              }`}
            >
              <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                exportFormat === 'xlsx' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'
              }`}>
                <FileSpreadsheet className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs font-extrabold text-slate-900">Excel Sheet (.xlsx)</div>
                <div className="text-[10px] text-slate-500 font-semibold">Leads + Summary Report tabs</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setExportFormat('csv')}
              className={`p-3 rounded-2xl border text-left transition-all flex items-center gap-3 ${
                exportFormat === 'csv'
                  ? 'bg-orange-50 border-orange-500 ring-1 ring-orange-500/30'
                  : 'bg-white border-slate-200 hover:bg-slate-50'
              }`}
            >
              <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                exportFormat === 'csv' ? 'bg-orange-500 text-white' : 'bg-slate-100 text-slate-600'
              }`}>
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs font-extrabold text-slate-900">CSV File (.csv)</div>
                <div className="text-[10px] text-slate-500 font-semibold">Universal comma-separated format</div>
              </div>
            </button>
          </div>

          {/* 5. Live Preview Banner */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-emerald-600" />
                <span className="text-xs font-extrabold text-slate-900">
                  Total Matching Leads: <span className="text-emerald-700 text-sm">{filteredLeads.length}</span>
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                <span className="px-2 py-0.5 rounded-full bg-purple-100 text-purple-800">
                  Qualified: {statusBreakdown.counts['Qualified']}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-orange-100 text-orange-800">
                  Proposal: {statusBreakdown.counts['Proposal Sent']}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                  Won: {statusBreakdown.counts['Deal Won']}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">
                  Contacted: {statusBreakdown.counts['Contacted']}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                  New: {statusBreakdown.counts['New Lead']}
                </span>
              </div>
            </div>

            {filteredLeads.length > 0 ? (
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-slate-100 text-slate-600 font-extrabold uppercase">
                    <tr>
                      <th className="px-3 py-2">Client</th>
                      <th className="px-3 py-2">Phone</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Service</th>
                      <th className="px-3 py-2">Agent</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredLeads.slice(0, 4).map((l) => (
                      <tr key={l.id} className="text-slate-700">
                        <td className="px-3 py-1.5 font-bold truncate max-w-[130px]">{l.name || 'Customer'}</td>
                        <td className="px-3 py-1.5 font-mono">{l.phone}</td>
                        <td className="px-3 py-1.5 font-bold">{getStageCategory(l.stage)}</td>
                        <td className="px-3 py-1.5 truncate max-w-[140px]">{l.serviceInterest || '—'}</td>
                        <td className="px-3 py-1.5">{l.assignedTo || 'Unassigned'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {filteredLeads.length > 4 && (
                  <div className="px-3 py-1.5 bg-slate-50 text-[10px] font-bold text-slate-500 text-center border-t border-slate-100">
                    + aur {filteredLeads.length - 4} leads Excel/CSV sheet mein shamil hongi
                  </div>
                )}
              </div>
            ) : (
              <div className="text-center py-4 text-xs font-bold text-slate-500">
                Is filter mein koi lead nahi mili. Waqt ya Status filter change karein.
              </div>
            )}
          </div>

          {downloadSuccess && (
            <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Download ho gayi: {downloadSuccess}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 transition-all"
          >
            Band Karein
          </button>
          <button
            type="button"
            disabled={filteredLeads.length === 0}
            onClick={handleDownload}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-extrabold text-white shadow-md transition-all ${
              filteredLeads.length === 0
                ? 'bg-slate-300 cursor-not-allowed shadow-none'
                : 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 shadow-emerald-600/25'
            }`}
          >
            <Download className="w-4 h-4" />
            <span>
              Download {exportFormat === 'xlsx' ? 'Excel (.xlsx)' : 'CSV (.csv)'} ({filteredLeads.length})
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
