import React, { useState, useMemo, useEffect } from 'react';
import * as XLSX from 'xlsx';
import {
  X,
  Download,
  FileSpreadsheet,
  FileText,
  Calendar,
  Copy,
  CheckCircle2,
  ExternalLink,
  Check
} from 'lucide-react';
import {
  formatChannelDisplayName,
  parseLeadDate,
  getLeadFirstDate,
  isLeadStatusActiveInPeriod
} from '../utils/leadFilters';
import { AMAZFAST_SERVICES, getServiceMeta } from '../data/servicesList';

const PERIOD_OPTIONS = [
  { id: 'today', label: 'Aaj (Today)' },
  { id: 'yesterday', label: 'Kal (Yesterday)' },
  { id: 'specific_date', label: 'Specific Date' },
  { id: 'week', label: 'Is Hafte (7d)' },
  { id: 'month', label: 'Is Mahine (30d)' },
  { id: 'specific_month', label: 'Specific Month' },
  { id: 'custom_range', label: 'Date Range' },
  { id: 'all', label: 'Saara Data (All)' },
];

const CATEGORY_FILTERS = [
  { id: 'all', label: 'Saari Leads (All)' },
  { id: 'New Lead', label: '🟡 New' },
  { id: 'Contacted', label: '🔵 Active' },
  { id: 'Qualified', label: '🟣 Qualified' },
  { id: 'Follow-up', label: '⏰ Follow-up' },
  { id: 'Meeting', label: '🤝 Meeting' },
  { id: 'No Response', label: '📵 No Reply' },
  { id: 'Deal Won', label: '🟢 Won' },
  { id: 'Lost', label: '🔴 Lost' },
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

function parseDealVal(raw) {
  if (!raw) return 0;
  const val = typeof raw === 'string' ? parseFloat(raw.replace(/[^0-9.]/g, '')) : Number(raw);
  return isNaN(val) ? 0 : val;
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

  const [period, setPeriod] = useState('today');
  const [specificDate, setSpecificDate] = useState(todayStr);
  const [specificMonth, setSpecificMonth] = useState(currentMonthStr);
  const [startDate, setStartDate] = useState(todayStr);
  const [endDate, setEndDate] = useState(todayStr);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [channelFilter, setChannelFilter] = useState(selectedChannel || 'all');
  const [serviceFilter, setServiceFilter] = useState('all');
  const [toastMsg, setToastMsg] = useState(null);

  const reminders = useMemo(() => {
    try {
      const saved = localStorage.getItem('crm_schedule_reminders');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      setChannelFilter(selectedChannel || 'all');
      setToastMsg(null);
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
    if (period === 'specific_date' && specificDate) {
      const y = dateObj.getFullYear();
      const m = String(dateObj.getMonth() + 1).padStart(2, '0');
      const d = String(dateObj.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}` === specificDate.trim();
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

  // Base channel + service filter
  const baseLeads = useMemo(() => {
    return leads.filter((l) => {
      if (channelFilter !== 'all' && l.channel !== channelFilter) return false;
      if (serviceFilter !== 'all') {
        const sm = getServiceMeta(l.serviceInterest);
        const matchService =
          (sm && (sm.id === serviceFilter || sm.shortLabel === serviceFilter)) ||
          String(l.serviceInterest || '').toLowerCase().includes(serviceFilter.toLowerCase());
        if (!matchService) return false;
      }
      return true;
    });
  }, [leads, channelFilter, serviceFilter]);

  // Arrival leads (matches Dashboard Total & New)
  const arrivalLeads = useMemo(() => {
    if (period === 'all') return baseLeads;
    return baseLeads.filter((l) => matchesDateInPeriod(getLeadFirstDate(l)));
  }, [baseLeads, period, specificDate, specificMonth, startDate, endDate]);

  // Status-active leads (arrived in period OR status/tag updated in period — matches Dashboard Qualified/Follow-up/Meeting/No Reply/Won/Lost)
  const statusLeads = useMemo(() => {
    if (period === 'all') return baseLeads;
    return baseLeads.filter((l) => {
      if (matchesDateInPeriod(getLeadFirstDate(l))) return true;
      if (period === 'specific_date') {
        return isLeadStatusActiveInPeriod(l, 'custom', specificDate);
      }
      if (period === 'today') return isLeadStatusActiveInPeriod(l, 'today');
      if (period === 'yesterday') return isLeadStatusActiveInPeriod(l, 'yesterday');
      if (period === 'week') return isLeadStatusActiveInPeriod(l, '7days');
      if (period === 'month') return isLeadStatusActiveInPeriod(l, '30days');
      return matchesDateInPeriod(parseLeadDate(l.statusUpdatedAt));
    });
  }, [baseLeads, period, specificDate, specificMonth, startDate, endDate]);

  // Exact Dashboard-aligned category buckets
  const buckets = useMemo(() => {
    const activeList = arrivalLeads.filter((l) => getStageCategory(l.stage) === 'Contacted');
    const qualifiedList = statusLeads.filter((l) => getStageCategory(l.stage) === 'Qualified');
    const followUpList = statusLeads.filter(
      (l) =>
        l.tags?.some((t) => t.trim().toLowerCase() === 'follow-up') ||
        /^follow-?up$/i.test(l.stage || '') ||
        reminders.some((r) => !r.completed && r.leadId === l.id)
    );
    const meetingList = statusLeads.filter(
      (l) =>
        l.tags?.some((t) => /meet|zoom|call schedule/i.test(t)) ||
        /meet/i.test(l.stage || '')
    );
    const noReplyList = statusLeads.filter(
      (l) =>
        l.tags?.some((t) => /no respon|no reply|ghost/i.test(t)) ||
        /no respon/i.test(l.stage || '')
    );
    const wonList = statusLeads.filter((l) => getStageCategory(l.stage) === 'Deal Won');
    const lostList = statusLeads.filter((l) => getStageCategory(l.stage) === 'Lost');

    return {
      total: arrivalLeads,
      newLeads: arrivalLeads,
      active: activeList,
      qualified: qualifiedList,
      followUp: followUpList,
      meeting: meetingList,
      noReply: noReplyList,
      won: wonList,
      lost: lostList,
    };
  }, [arrivalLeads, statusLeads, reminders]);

  const exportList = useMemo(() => {
    if (categoryFilter === 'all') {
      // Combine arrivalLeads + statusLeads uniquely so all categorized clients are included
      const map = new Map();
      arrivalLeads.forEach((l) => map.set(l.id, l));
      statusLeads.forEach((l) => map.set(l.id, l));
      return Array.from(map.values());
    }
    if (categoryFilter === 'New Lead') return buckets.newLeads;
    if (categoryFilter === 'Contacted') return buckets.active;
    if (categoryFilter === 'Qualified') return buckets.qualified;
    if (categoryFilter === 'Follow-up') return buckets.followUp;
    if (categoryFilter === 'Meeting') return buckets.meeting;
    if (categoryFilter === 'No Response') return buckets.noReply;
    if (categoryFilter === 'Deal Won') return buckets.won;
    if (categoryFilter === 'Lost') return buckets.lost;
    return arrivalLeads;
  }, [categoryFilter, arrivalLeads, statusLeads, buckets]);

  const getPeriodDisplay = () => {
    if (period === 'today') return `Today (${todayStr})`;
    if (period === 'yesterday') return 'Yesterday';
    if (period === 'specific_date') return specificDate;
    if (period === 'week') return 'Last 7 Days';
    if (period === 'month') return 'Last 30 Days';
    if (period === 'specific_month') return `Month ${specificMonth}`;
    if (period === 'custom_range') return `${startDate} to ${endDate}`;
    return 'All Time';
  };

  const mapLeadRow = (l, idx) => ({
    'Sr #': idx + 1,
    'Client Name': l.name || l.phone || 'Customer',
    'Phone Number': l.phone || '',
    'Status': getStageCategory(l.stage),
    'Tags': Array.isArray(l.tags) && l.tags.length > 0 ? l.tags.join(', ') : '',
    'Service Interest': l.serviceInterest || 'Not Specified',
    'Deal Value': parseDealVal(l.dealValue),
    'Currency': l.currency || 'PKR',
    'WhatsApp Line': channelLookup[l.channel] || l.channelName || 'WhatsApp',
    'Assigned Agent': l.assignedTo || 'Unassigned',
    'First Message Date': formatDateReadable(getLeadFirstDate(l)),
    'Last Message Date': formatDateReadable(l.rawLastMessageAt || l.lastMessageAt),
    'Last Message': (l.lastMessage || '').replace(/\r?\n/g, ' ').slice(0, 180),
  });

  const buildSummaryRows = () => {
    const sumVal = (arr) => arr.reduce((acc, x) => acc + parseDealVal(x.dealValue), 0);
    return [
      { Section: 'Report Period', Count: getPeriodDisplay(), Description: `Exported by ${currentUser?.name || 'Admin'} on ${new Date().toLocaleString()}`, DealValue: '' },
      { Section: 'WhatsApp Line', Count: channelFilter === 'all' ? 'Saare Numbers' : (channelLookup[channelFilter] || channelFilter), Description: serviceFilter === 'all' ? 'All Services' : serviceFilter, DealValue: '' },
      { Section: '', Count: '', Description: '', DealValue: '' },
      { Section: 'Kul / Total', Count: buckets.total.length, Description: 'Tamaam Aayi Hui Leads', DealValue: sumVal(buckets.total) },
      { Section: 'Naye / New', Count: buckets.newLeads.length, Description: 'Pehla Msg Aaya Hai', DealValue: sumVal(buckets.newLeads) },
      { Section: 'Active / Contacted', Count: buckets.active.length, Description: 'Rabta Hua (Chat Chalu)', DealValue: sumVal(buckets.active) },
      { Section: 'Genuine / Qualified', Count: buckets.qualified.length, Description: 'Genuine Quality Buyers', DealValue: sumVal(buckets.qualified) },
      { Section: 'Follow-up', Count: buckets.followUp.length, Description: 'Follow-up Call / Message', DealValue: sumVal(buckets.followUp) },
      { Section: 'Meeting', Count: buckets.meeting.length, Description: 'Kin Se Meeting Hai', DealValue: sumVal(buckets.meeting) },
      { Section: 'Pending / No Reply', Count: buckets.noReply.length, Description: 'Jawab Nahi Aaya', DealValue: sumVal(buckets.noReply) },
      { Section: 'Sales / Won', Count: buckets.won.length, Description: 'Closed Deals', DealValue: sumVal(buckets.won) },
      { Section: 'Rejected / Lost', Count: buckets.lost.length, Description: 'Unqualified / Lost', DealValue: sumVal(buckets.lost) },
    ];
  };

  const colWidths = [
    { wch: 6 },
    { wch: 24 },
    { wch: 18 },
    { wch: 15 },
    { wch: 22 },
    { wch: 24 },
    { wch: 12 },
    { wch: 10 },
    { wch: 24 },
    { wch: 16 },
    { wch: 22 },
    { wch: 22 },
    { wch: 40 },
  ];

  const handleDownloadXlsx = () => {
    const wb = XLSX.utils.book_new();

    // 1. Summary Sheet (matches Dashboard cards 100%)
    const wsSummary = XLSX.utils.json_to_sheet(buildSummaryRows());
    wsSummary['!cols'] = [{ wch: 24 }, { wch: 18 }, { wch: 36 }, { wch: 16 }];
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');

    // 2. Main Clients List
    const mainRows = exportList.map(mapLeadRow);
    const wsClients = XLSX.utils.json_to_sheet(mainRows.length > 0 ? mainRows : [{ Info: 'No leads matched this filter' }]);
    wsClients['!cols'] = colWidths;
    XLSX.utils.book_append_sheet(wb, wsClients, 'All Clients');

    // 3. Separate tabs per category when exporting All
    if (categoryFilter === 'all') {
      const extraTabs = [
        { name: 'Qualified', list: buckets.qualified },
        { name: 'Follow-up', list: buckets.followUp },
        { name: 'Meeting', list: buckets.meeting },
        { name: 'No Reply', list: buckets.noReply },
        { name: 'Won', list: buckets.won },
        { name: 'Lost', list: buckets.lost },
      ];
      extraTabs.forEach((tab) => {
        if (tab.list.length > 0) {
          const ws = XLSX.utils.json_to_sheet(tab.list.map(mapLeadRow));
          ws['!cols'] = colWidths;
          XLSX.utils.book_append_sheet(wb, ws, tab.name);
        }
      });
    }

    const safePeriod = getPeriodDisplay().replace(/[^a-zA-Z0-9_-]+/g, '_');
    const fileName = `AmazFast_Report_${safePeriod}.xlsx`;
    XLSX.writeFile(wb, fileName);
    setToastMsg(`Excel file download ho gayi: ${fileName} (Google Sheets mein direct upload/open ho jayegi)`);
  };

  const handleDownloadCsv = () => {
    const summary = buildSummaryRows();
    const rows = exportList.map(mapLeadRow);

    const lines = [];
    lines.push(['SUMMARY REPORT', getPeriodDisplay(), '', ''].map(csvEscape).join(','));
    lines.push(['Category', 'Count', 'Details', 'Deal Value'].map(csvEscape).join(','));
    summary.slice(3).forEach((s) => {
      lines.push([s.Section, s.Count, s.Description, s.DealValue].map(csvEscape).join(','));
    });
    lines.push('');

    if (rows.length > 0) {
      const headers = Object.keys(rows[0]);
      lines.push(headers.map(csvEscape).join(','));
      rows.forEach((r) => {
        lines.push(headers.map((h) => csvEscape(r[h])).join(','));
      });
    }

    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safePeriod = getPeriodDisplay().replace(/[^a-zA-Z0-9_-]+/g, '_');
    const fileName = `AmazFast_Report_${safePeriod}.csv`;
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setToastMsg(`CSV file download ho gayi: ${fileName}`);
  };

  const handleCopyForGoogleSheets = async () => {
    const summary = buildSummaryRows().slice(3);
    const rows = exportList.map(mapLeadRow);

    const tsvLines = [];
    tsvLines.push(`AmazFast CRM Report\t${getPeriodDisplay()}`);
    tsvLines.push(`Category\tCount\tDetails\tDeal Value`);
    summary.forEach((s) => {
      tsvLines.push(`${s.Section}\t${s.Count}\t${s.Description}\t${s.DealValue}`);
    });
    tsvLines.push('');

    if (rows.length > 0) {
      const headers = Object.keys(rows[0]);
      tsvLines.push(headers.join('\t'));
      rows.forEach((r) => {
        tsvLines.push(headers.map((h) => String(r[h] ?? '').replace(/[\t\r\n]+/g, ' ')).join('\t'));
      });
    }

    try {
      await navigator.clipboard.writeText(tsvLines.join('\n'));
      setToastMsg('Data copy ho gaya! Ab Google Sheets khol kar Ctrl+V dabayein — saare columns & numbers aa jayenge.');
    } catch {
      setToastMsg('Copy nahi ho saka, please Excel (.xlsx) download karke Google Sheets mein open karein.');
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl w-full max-w-2xl max-h-[92vh] overflow-hidden shadow-2xl border border-slate-200 flex flex-col animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Clean Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-xs">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                SpreadSheet / Google Sheets Report
              </h2>
              <p className="text-[11px] text-slate-500 font-medium">
                Date aur Status chunein — Summary + saare client numbers sheet mein milenge
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-all"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Clean Spacious Body */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {/* 1. Date / Period */}
          <div className="space-y-2.5">
            <label className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-emerald-600" />
              1. Date / Waqt Chunein
            </label>
            <div className="flex flex-wrap gap-1.5">
              {PERIOD_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPeriod(opt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all ${
                    period === opt.id
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {period === 'specific_date' && (
              <div className="flex items-center gap-2 pt-1">
                <span className="text-xs font-bold text-slate-600">Taareekh:</span>
                <input
                  type="date"
                  value={specificDate}
                  onChange={(e) => setSpecificDate(e.target.value)}
                  className="px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-bold text-slate-900 focus:outline-none focus:border-emerald-500"
                />
              </div>
            )}

            {period === 'specific_month' && (
              <div className="flex items-center gap-2 pt-1">
                <span className="text-xs font-bold text-slate-600">Mahina:</span>
                <input
                  type="month"
                  value={specificMonth}
                  onChange={(e) => setSpecificMonth(e.target.value)}
                  className="px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-bold text-slate-900 focus:outline-none focus:border-emerald-500"
                />
              </div>
            )}

            {period === 'custom_range' && (
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-slate-600">From:</span>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-bold text-slate-900"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-slate-600">To:</span>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-bold text-slate-900"
                  />
                </div>
              </div>
            )}
          </div>

          {/* 2. Channel + Service + Status Dropdowns (Clean 3-column grid, zero clutter) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 mb-1 block">
                Client Status
              </label>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-emerald-500"
              >
                {CATEGORY_FILTERS.map((cf) => (
                  <option key={cf.id} value={cf.id}>{cf.label}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 mb-1 block">
                WhatsApp Line
              </label>
              <select
                value={channelFilter}
                onChange={(e) => setChannelFilter(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-emerald-500"
              >
                <option value="all">🌐 Saare Numbers</option>
                {channels.filter((c) => c.id !== 'all').map((c) => (
                  <option key={c.id} value={c.id}>{c.flag} {formatChannelDisplayName(c)}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 mb-1 block">
                Service
              </label>
              <select
                value={serviceFilter}
                onChange={(e) => setServiceFilter(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-emerald-500"
              >
                <option value="all">💼 Saari Services</option>
                {AMAZFAST_SERVICES.map((s) => (
                  <option key={s.id} value={s.shortLabel}>{s.label}</option>
                ))}
              </select>
            </div>
          </div>

          {/* 3. Clean 9-Card Summary Grid (Exact numbers that go into Google Sheets Summary) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                3. Sheet Summary Preview ({getPeriodDisplay()})
              </span>
              <span className="text-xs font-extrabold text-emerald-700">
                Export Rows: {exportList.length} Clients
              </span>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {[
                { label: '📊 Total', count: buckets.total.length, cls: 'bg-slate-50 border-slate-200 text-slate-900' },
                { label: '🟡 New', count: buckets.newLeads.length, cls: 'bg-amber-50/70 border-amber-200 text-amber-900' },
                { label: '🔵 Active', count: buckets.active.length, cls: 'bg-blue-50/70 border-blue-200 text-blue-900' },
                { label: '🟣 Qualified', count: buckets.qualified.length, cls: 'bg-purple-50/70 border-purple-200 text-purple-900' },
                { label: '⏰ Follow-up', count: buckets.followUp.length, cls: 'bg-cyan-50/70 border-cyan-200 text-cyan-900' },
                { label: '🤝 Meeting', count: buckets.meeting.length, cls: 'bg-sky-50/70 border-sky-200 text-sky-900' },
                { label: '📵 No Reply', count: buckets.noReply.length, cls: 'bg-slate-100 border-slate-200 text-slate-800' },
                { label: '🟢 Won', count: buckets.won.length, cls: 'bg-emerald-50/70 border-emerald-200 text-emerald-900' },
                { label: '🔴 Lost', count: buckets.lost.length, cls: 'bg-rose-50/70 border-rose-200 text-rose-900' },
              ].map((item) => (
                <div key={item.label} className={`rounded-xl border px-3 py-2 ${item.cls}`}>
                  <div className="text-[10px] font-bold opacity-80 truncate">{item.label}</div>
                  <div className="text-base font-black leading-tight mt-0.5">{item.count}</div>
                </div>
              ))}
            </div>
          </div>

          {toastMsg && (
            <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{toastMsg}</span>
              </div>
              <a
                href="https://sheets.new"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700 shrink-0"
              >
                <span>Open Google Sheets</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}
        </div>

        {/* Clean Action Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleCopyForGoogleSheets}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 transition-all"
            title="Copy karke seedha Google Sheets mein Ctrl+V karein"
          >
            <Copy className="w-3.5 h-3.5 text-slate-600" />
            <span>Copy for Google Sheets</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 transition-all"
            >
              <FileText className="w-3.5 h-3.5 text-orange-600" />
              <span>CSV</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadXlsx}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold text-white bg-emerald-600 hover:bg-emerald-700 shadow-sm transition-all"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Excel (.xlsx)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
