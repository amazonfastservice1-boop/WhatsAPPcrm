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
  ExternalLink
} from 'lucide-react';
import {
  formatChannelDisplayName,
  parseLeadDate,
  getLeadFirstDate,
  isLeadStatusActiveInPeriod
} from '../utils/leadFilters';
import { AMAZFAST_SERVICES, getServiceMeta } from '../data/servicesList';

const PERIOD_OPTIONS = [
  { id: 'today', label: 'Aaj' },
  { id: 'yesterday', label: 'Kal' },
  { id: 'specific_date', label: 'Specific Date' },
  { id: 'week', label: 'Week (7d)' },
  { id: 'month', label: 'Month (30d)' },
  { id: 'specific_month', label: 'Specific Month' },
  { id: 'custom_range', label: 'Date Range' },
  { id: 'all', label: 'All Data' },
];

const CATEGORY_FILTERS = [
  { id: 'all', label: 'Saari Leads (All)' },
  { id: 'New Lead', label: 'New' },
  { id: 'Contacted', label: 'Active' },
  { id: 'Qualified', label: 'Qualified' },
  { id: 'Follow-up', label: 'Follow-up' },
  { id: 'Meeting', label: 'Meeting' },
  { id: 'No Response', label: 'No Reply' },
  { id: 'Deal Won', label: 'Won' },
  { id: 'Lost', label: 'Lost' },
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

  const arrivalLeads = useMemo(() => {
    if (period === 'all') return baseLeads;
    return baseLeads.filter((l) => matchesDateInPeriod(getLeadFirstDate(l)));
  }, [baseLeads, period, specificDate, specificMonth, startDate, endDate]);

  const statusLeads = useMemo(() => {
    if (period === 'all') return baseLeads;
    return baseLeads.filter((l) => {
      if (matchesDateInPeriod(getLeadFirstDate(l))) return true;
      if (period === 'specific_date') return isLeadStatusActiveInPeriod(l, 'custom', specificDate);
      if (period === 'today') return isLeadStatusActiveInPeriod(l, 'today');
      if (period === 'yesterday') return isLeadStatusActiveInPeriod(l, 'yesterday');
      if (period === 'week') return isLeadStatusActiveInPeriod(l, '7days');
      if (period === 'month') return isLeadStatusActiveInPeriod(l, '30days');
      return matchesDateInPeriod(parseLeadDate(l.statusUpdatedAt));
    });
  }, [baseLeads, period, specificDate, specificMonth, startDate, endDate]);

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
  });

  const buildSummaryItems = () => {
    const sumVal = (arr) => arr.reduce((acc, x) => acc + parseDealVal(x.dealValue), 0);
    return [
      { Category: 'Kul / Total', Count: buckets.total.length, Details: 'Tamaam Aayi Hui Leads', 'Deal Value': sumVal(buckets.total) },
      { Category: 'Naye / New', Count: buckets.newLeads.length, Details: 'Pehla Msg Aaya Hai', 'Deal Value': sumVal(buckets.newLeads) },
      { Category: 'Active / Contacted', Count: buckets.active.length, Details: 'Rabta Hua (Chat Chalu)', 'Deal Value': sumVal(buckets.active) },
      { Category: 'Genuine / Qualified', Count: buckets.qualified.length, Details: 'Genuine Quality Buyers', 'Deal Value': sumVal(buckets.qualified) },
      { Category: 'Follow-up', Count: buckets.followUp.length, Details: 'Follow-up Call / Message', 'Deal Value': sumVal(buckets.followUp) },
      { Category: 'Meeting', Count: buckets.meeting.length, Details: 'Kin Se Meeting Hai', 'Deal Value': sumVal(buckets.meeting) },
      { Category: 'Pending / No Reply', Count: buckets.noReply.length, Details: 'Jawab Nahi Aaya', 'Deal Value': sumVal(buckets.noReply) },
      { Category: 'Sales / Won', Count: buckets.won.length, Details: 'Closed Deals', 'Deal Value': sumVal(buckets.won) },
      { Category: 'Rejected / Lost', Count: buckets.lost.length, Details: 'Unqualified / Lost', 'Deal Value': sumVal(buckets.lost) },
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
  ];

  const buildCategorizedSections = () => {
    const allDefs = [
      { id: 'Qualified', title: 'Qualified (Genuine Buyers)', tab: 'Qualified', headerBg: '#7e22ce', rowBg: '#faf5ff', list: buckets.qualified },
      { id: 'Follow-up', title: 'Follow-up Leads', tab: 'Follow-up', headerBg: '#0e7490', rowBg: '#ecfeff', list: buckets.followUp },
      { id: 'Meeting', title: 'Meeting Scheduled', tab: 'Meeting', headerBg: '#0369a1', rowBg: '#f0f9ff', list: buckets.meeting },
      { id: 'No Response', title: 'No Reply / No Response (Jawab Nahi Aaya)', tab: 'No Reply', headerBg: '#334155', rowBg: '#f8fafc', list: buckets.noReply },
      { id: 'Deal Won', title: 'Deal Won (Closed Sales)', tab: 'Won', headerBg: '#047857', rowBg: '#ecfdf5', list: buckets.won },
      { id: 'Lost', title: 'Rejected / Lost (Unqualified)', tab: 'Lost', headerBg: '#be123c', rowBg: '#fff1f2', list: buckets.lost },
      { id: 'Contacted', title: 'Active (Contacted / Chat Chalu)', tab: 'Active', headerBg: '#1d4ed8', rowBg: '#eff6ff', list: buckets.active },
      { id: 'New Lead', title: 'New Leads (Naye Customers)', tab: 'New Leads', headerBg: '#b45309', rowBg: '#fffbeb', list: buckets.newLeads },
    ];

    if (categoryFilter !== 'all') {
      const match = allDefs.find((d) => d.id === categoryFilter);
      return match ? [match] : [{ id: categoryFilter, title: categoryFilter, tab: categoryFilter, headerBg: '#0f172a', rowBg: '#f8fafc', list: exportList }];
    }
    return allDefs.filter((d) => d.list.length > 0);
  };

  const handleDownloadXlsx = () => {
    const wb = XLSX.utils.book_new();

    // 1. Clean Summary Sheet
    const wsSummary = XLSX.utils.json_to_sheet(buildSummaryItems());
    wsSummary['!cols'] = [{ wch: 24 }, { wch: 12 }, { wch: 32 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');

    // 2. All Clients
    const mainRows = exportList.map(mapLeadRow);
    const wsClients = XLSX.utils.json_to_sheet(mainRows.length > 0 ? mainRows : [{ Info: 'No leads matched this filter' }]);
    wsClients['!cols'] = colWidths;
    XLSX.utils.book_append_sheet(wb, wsClients, 'All Clients');

    // 3. Separate tabs per category (Qualified, Follow-up, Meeting, No Reply, Won, Lost, Active, New Leads)
    if (categoryFilter === 'all') {
      buildCategorizedSections().forEach((sec) => {
        const ws = XLSX.utils.json_to_sheet(sec.list.map(mapLeadRow));
        ws['!cols'] = colWidths;
        XLSX.utils.book_append_sheet(wb, ws, sec.tab);
      });
    }

    const safePeriod = getPeriodDisplay().replace(/[^a-zA-Z0-9_-]+/g, '_');
    const fileName = `AmazFast_Report_${safePeriod}.xlsx`;
    XLSX.writeFile(wb, fileName);
    setToastMsg(`Excel file download ho gayi: ${fileName}`);
  };

  const handleDownloadCsv = () => {
    const rows = exportList.map(mapLeadRow);
    if (rows.length === 0) return;

    const headers = Object.keys(rows[0]);
    const lines = [
      headers.map(csvEscape).join(','),
      ...rows.map((r) => headers.map((h) => csvEscape(r[h])).join(',')),
    ];

    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safePeriod = getPeriodDisplay().replace(/[^a-zA-Z0-9_-]+/g, '_');
    const fileName = `AmazFast_Clients_${safePeriod}.csv`;
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setToastMsg(`CSV file download ho gayi: ${fileName}`);
  };

  const handleCopyForGoogleSheets = async () => {
    const summary = buildSummaryItems();
    const sections = buildCategorizedSections();
    const sampleRow = mapLeadRow(exportList[0] || {});
    const headers = Object.keys(sampleRow);

    // Plain TSV fallback with separated sections
    const tsvLines = [
      `AmazFast WhatsApp CRM Report\t${getPeriodDisplay()}\tTotal Clients: ${exportList.length}`,
      `Category\tCount\tDetails\tDeal Value`,
      ...summary.map((s) => `${s.Category}\t${s.Count}\t${s.Details}\t${s['Deal Value']}`),
      '',
    ];
    sections.forEach((sec) => {
      tsvLines.push(`=== ${sec.title} (${sec.list.length}) ===`);
      tsvLines.push(headers.join('\t'));
      sec.list.map(mapLeadRow).forEach((r) => {
        tsvLines.push(headers.map((h) => String(r[h] ?? '').replace(/[\t\r\n]+/g, ' ')).join('\t'));
      });
      tsvLines.push('');
    });
    const tsvText = tsvLines.join('\n');

    // Rich HTML tables so Google Sheets preserves separate colored sections on Ctrl+V!
    const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const summaryColors = ['#f1f5f9', '#fef3c7', '#dbeafe', '#f3e8ff', '#cffafe', '#e0f2fe', '#e2e8f0', '#d1fae5', '#ffe4e6'];

    const sectionHtmlBlocks = sections.map((sec) => {
      const secRows = sec.list.map(mapLeadRow);
      return `
        <tr><td colspan="${headers.length}"></td></tr>
        <tr>
          <td colspan="${headers.length}" style="background:${sec.headerBg};color:#ffffff;font-weight:bold;font-size:12px;padding:6px;">
            ${esc(sec.title)} — ${secRows.length} Clients
          </td>
        </tr>
        <tr>
          ${headers.map((h) => `<th style="background:#0f172a;color:#ffffff;font-weight:bold;border:1px solid #cbd5e1;">${esc(h)}</th>`).join('')}
        </tr>
        ${secRows.map((r, idx) => `
          <tr>
            ${headers.map((h) => {
              const bg = idx % 2 === 0 ? '#ffffff' : sec.rowBg;
              const fw = h === 'Client Name' || h === 'Phone Number' ? 'font-weight:bold;' : '';
              return `<td style="background:${bg};${fw}border:1px solid #e2e8f0;">${esc(r[h])}</td>`;
            }).join('')}
          </tr>
        `).join('')}
      `;
    }).join('');

    const html = `
      <table>
        <tr>
          <td colspan="4" style="background:#0f172a;color:#ffffff;font-weight:bold;font-size:14px;padding:8px;">AmazFast WhatsApp CRM — ${esc(getPeriodDisplay())}</td>
        </tr>
        <tr>
          <th style="background:#065f46;color:#ffffff;font-weight:bold;border:1px solid #cbd5e1;">Category</th>
          <th style="background:#065f46;color:#ffffff;font-weight:bold;border:1px solid #cbd5e1;">Count</th>
          <th style="background:#065f46;color:#ffffff;font-weight:bold;border:1px solid #cbd5e1;">Details</th>
          <th style="background:#065f46;color:#ffffff;font-weight:bold;border:1px solid #cbd5e1;">Deal Value</th>
        </tr>
        ${summary.map((s, i) => `
          <tr>
            <td style="background:${summaryColors[i] || '#ffffff'};font-weight:bold;border:1px solid #cbd5e1;">${esc(s.Category)}</td>
            <td style="background:${summaryColors[i] || '#ffffff'};font-weight:bold;border:1px solid #cbd5e1;">${esc(s.Count)}</td>
            <td style="background:${summaryColors[i] || '#ffffff'};border:1px solid #cbd5e1;">${esc(s.Details)}</td>
            <td style="background:${summaryColors[i] || '#ffffff'};border:1px solid #cbd5e1;">${esc(s['Deal Value'])}</td>
          </tr>
        `).join('')}
        ${sectionHtmlBlocks}
      </table>
    `;

    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([html], { type: 'text/html' }),
            'text/plain': new Blob([tsvText], { type: 'text/plain' }),
          }),
        ]);
      } else {
        await navigator.clipboard.writeText(tsvText);
      }
      window.open('https://sheets.new', '_blank', 'noopener,noreferrer');
      setToastMsg('Alag-alag sections copy ho gaye aur Google Sheets khul gayi! Cell A1 mein Ctrl+V dabayein.');
    } catch {
      setToastMsg('Copy nahi ho saka, please Excel (.xlsx) download karke Google Sheets mein open karein.');
    }
  };

  // Portrait A4 optimized Google Doc (.doc) — separate table per category!
  const handleDownloadGoogleDoc = () => {
    const summary = buildSummaryItems();
    const sections = buildCategorizedSections();
    const escHtml = (v) =>
      String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    const sectionTablesHtml = sections.map((sec, sIdx) => {
      const secRows = sec.list.map(mapLeadRow);
      return `
        <h2 style="border-bottom: 2px solid ${sec.headerBg}; color: ${sec.headerBg};">
          ${sIdx + 2}. ${escHtml(sec.title)} (${secRows.length})
        </h2>
        <table>
          <thead>
            <tr>
              <th style="width:6%;">#</th>
              <th style="width:32%;">Client &amp; Phone</th>
              <th style="width:34%;">Status, Tags &amp; Service</th>
              <th style="width:28%;">Agent &amp; Date</th>
            </tr>
          </thead>
          <tbody>
            ${secRows.map((r) => `
              <tr>
                <td>${r['Sr #']}</td>
                <td>
                  <b>${escHtml(r['Client Name'])}</b><br/>
                  <span class="muted">${escHtml(r['Phone Number'])}</span>
                </td>
                <td>
                  <span class="badge" style="color:${sec.headerBg};">${escHtml(r['Status'])}</span>${r['Tags'] ? ` <span class="muted">(${escHtml(r['Tags'])})</span>` : ''}<br/>
                  <span class="muted">${escHtml(r['Service Interest'])}</span>
                </td>
                <td>
                  <b>${escHtml(r['Assigned Agent'])}</b><br/>
                  <span class="muted">${escHtml(r['First Message Date'])}</span>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
    }).join('');

    const html = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>AmazFast CRM Report - ${escHtml(getPeriodDisplay())}</title>
<style>
  @page { size: A4 portrait; margin: 16mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #1e293b; font-size: 11px; line-height: 1.45; }
  .banner { background-color: #0f172a; color: #ffffff; padding: 14px 18px; margin-bottom: 14px; }
  .banner h1 { margin: 0 0 4px 0; font-size: 18px; letter-spacing: -0.2px; }
  .banner p { margin: 0; font-size: 11px; color: #cbd5e1; }
  h2 { font-size: 13px; color: #0f172a; border-bottom: 2px solid #059669; padding-bottom: 4px; margin: 18px 0 8px 0; text-transform: uppercase; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
  th { background-color: #f1f5f9; color: #0f172a; font-weight: bold; text-align: left; padding: 7px 8px; border: 1px solid #cbd5e1; font-size: 10px; }
  td { padding: 7px 8px; border: 1px solid #e2e8f0; vertical-align: top; font-size: 10px; }
  tr:nth-child(even) td { background-color: #f8fafc; }
  .badge { font-weight: bold; color: #065f46; }
  .muted { color: #64748b; font-size: 9px; }
</style>
</head>
<body>
  <div class="banner">
    <h1>AmazFast WhatsApp CRM — Executive Report</h1>
    <p>Period: <b>${escHtml(getPeriodDisplay())}</b> &nbsp;|&nbsp; Total Clients: <b>${exportList.length}</b> &nbsp;|&nbsp; Exported: ${escHtml(new Date().toLocaleString())}</p>
  </div>

  <h2>1. Dashboard Summary</h2>
  <table>
    <thead>
      <tr>
        <th style="width:28%;">Category</th>
        <th style="width:14%;">Count</th>
        <th style="width:40%;">Details</th>
        <th style="width:18%;">Deal Value</th>
      </tr>
    </thead>
    <tbody>
      ${summary.map((s) => `
        <tr>
          <td><b>${escHtml(s.Category)}</b></td>
          <td class="badge">${escHtml(s.Count)}</td>
          <td>${escHtml(s.Details)}</td>
          <td>${escHtml(s['Deal Value'])}</td>
        </tr>
      `).join('')}
    </tbody>
  </table>

  ${sectionTablesHtml}
</body>
</html>`;

    const blob = new Blob(['\uFEFF', html], { type: 'application/msword;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safePeriod = getPeriodDisplay().replace(/[^a-zA-Z0-9_-]+/g, '_');
    const fileName = `AmazFast_Report_${safePeriod}.doc`;
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setToastMsg(`Clean Google Doc (.doc) download ho gayi: ${fileName}`);
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden shadow-2xl border border-slate-200 flex flex-col animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Minimal Clean Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900">Export Reports</h2>
              <p className="text-xs text-slate-500">Excel, Google Sheets &amp; Google Docs</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-all"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Clean Spacious Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {/* 1. Date / Period */}
          <div className="space-y-2">
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-slate-600" />
              Select Date / Period
            </label>
            <div className="flex flex-wrap gap-1.5">
              {PERIOD_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPeriod(opt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                    period === opt.id
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {period === 'specific_date' && (
              <div className="pt-1">
                <input
                  type="date"
                  value={specificDate}
                  onChange={(e) => setSpecificDate(e.target.value)}
                  className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800"
                />
              </div>
            )}

            {period === 'specific_month' && (
              <div className="pt-1">
                <input
                  type="month"
                  value={specificMonth}
                  onChange={(e) => setSpecificMonth(e.target.value)}
                  className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800"
                />
              </div>
            )}

            {period === 'custom_range' && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800"
                />
                <span className="text-xs text-slate-400">to</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800"
                />
              </div>
            )}
          </div>

          {/* 2. Clean 3 Dropdown Filters */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1 block">
                Status
              </label>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:border-slate-400"
              >
                {CATEGORY_FILTERS.map((cf) => (
                  <option key={cf.id} value={cf.id}>{cf.label}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1 block">
                WhatsApp Line
              </label>
              <select
                value={channelFilter}
                onChange={(e) => setChannelFilter(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:border-slate-400"
              >
                <option value="all">Saare Numbers</option>
                {channels.filter((c) => c.id !== 'all').map((c) => (
                  <option key={c.id} value={c.id}>{formatChannelDisplayName(c)}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1 block">
                Service
              </label>
              <select
                value={serviceFilter}
                onChange={(e) => setServiceFilter(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:border-slate-400"
              >
                <option value="all">Saari Services</option>
                {AMAZFAST_SERVICES.map((s) => (
                  <option key={s.id} value={s.shortLabel}>{s.label}</option>
                ))}
              </select>
            </div>
          </div>

          {/* 3. Clean Minimal Summary Card */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-600">{getPeriodDisplay()}</span>
              <span className="text-xs font-extrabold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                {exportList.length} Clients Ready
              </span>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {[
                { label: 'Total', count: buckets.total.length },
                { label: 'New', count: buckets.newLeads.length },
                { label: 'Active', count: buckets.active.length },
                { label: 'Qualified', count: buckets.qualified.length },
                { label: 'Follow-up', count: buckets.followUp.length },
                { label: 'Meeting', count: buckets.meeting.length },
                { label: 'No Reply', count: buckets.noReply.length },
                { label: 'Won', count: buckets.won.length },
                { label: 'Lost', count: buckets.lost.length },
              ].map((item) => (
                <div key={item.label} className="bg-white rounded-lg border border-slate-200/80 px-3 py-2">
                  <div className="text-[10px] font-semibold text-slate-500">{item.label}</div>
                  <div className="text-sm font-extrabold text-slate-900">{item.count}</div>
                </div>
              ))}
            </div>
          </div>

          {toastMsg && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold">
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
                <span>Open Sheet</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}
        </div>

        {/* Clean Action Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 transition-all"
            >
              CSV
            </button>
            <button
              type="button"
              onClick={handleDownloadGoogleDoc}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-800 bg-white border border-slate-200 hover:bg-slate-100 transition-all"
            >
              <FileText className="w-3.5 h-3.5 text-blue-600" />
              <span>Google Doc</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadXlsx}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 transition-all"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Excel (.xlsx)</span>
            </button>

            <button
              type="button"
              onClick={handleCopyForGoogleSheets}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 shadow-xs transition-all"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy &amp; Open Google Sheet</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
