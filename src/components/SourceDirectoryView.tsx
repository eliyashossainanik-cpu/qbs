import { useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, Play, Search } from 'lucide-react';
import {
  SOURCE_DIRECTORY,
  type SourceAccessType,
  type SourceEntry,
} from '../data/sourceRegistry';
import type { ExamCategory } from '../types/question';
import { EXAM_CATEGORIES } from '../types/question';

export interface ScraperLaunchIntent {
  tab: 'bulk_bd' | 'feed' | 'site_crawl' | 'raw';
  url?: string;
  pages?: number;
  datasetPresetId?: string;
  nonce: number;
}

interface SourceDirectoryViewProps {
  onLaunchScrape: (intent: Omit<ScraperLaunchIntent, 'nonce'>) => void;
}

const ACCESS_LABELS: Record<SourceAccessType, { label: string; style: string }> = {
  open_dataset: {
    label: 'Open Dataset (Bulk)',
    style: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  sitemap_crawl: {
    label: 'Sitemap + Fast HTML',
    style: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  fast_html: {
    label: 'Fast Paginated HTML',
    style: 'bg-teal-50 text-teal-800 border-teal-200',
  },
  ai_extract: {
    label: 'AI Structured Parse',
    style: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  login_gated: {
    label: 'Login / PDF OCR',
    style: 'bg-slate-100 text-slate-600 border-slate-200',
  },
};

export function SourceDirectoryView({ onLaunchScrape }: SourceDirectoryViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<ExamCategory | 'ALL'>('ALL');
  const [selectedAccess, setSelectedAccess] = useState<SourceAccessType | 'ALL'>('ALL');
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return SOURCE_DIRECTORY.filter((s) => {
      if (selectedCategory !== 'ALL' && !s.categories.includes(selectedCategory)) return false;
      if (selectedAccess !== 'ALL' && s.access !== selectedAccess) return false;
      if (q) {
        const hay = `${s.name} ${s.domain} ${s.url} ${s.notes} ${s.categories.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [selectedCategory, selectedAccess, search]);

  const copySingle = async (entry: SourceEntry) => {
    try {
      await navigator.clipboard.writeText(entry.url);
      setCopiedId(entry.id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const copyAllLinks = async () => {
    const text = filtered
      .map(
        (s) =>
          `${s.name} [${s.categories.join(', ')}] (${s.estimatedVolume})\n${s.url}\n${s.notes}`
      )
      .join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedAll(true);
      setTimeout(() => setCopiedAll(false), 2000);
    } catch {
      // ignore
    }
  };

  const triggerScrape = (entry: SourceEntry) => {
    const act = entry.scrapeAction;
    if (!act) return;
    if (act.kind === 'dataset_bulk') {
      onLaunchScrape({
        tab: 'feed',
        datasetPresetId: act.datasetPresetId,
        url: act.targetUrl,
      });
    } else if (act.kind === 'site_crawl') {
      onLaunchScrape({
        tab: 'site_crawl',
        url: act.targetUrl,
        pages: act.defaultPages || 20,
      });
    } else if (act.kind === 'raw_ocr') {
      onLaunchScrape({
        tab: 'raw',
      });
    } else {
      onLaunchScrape({
        tab: 'site_crawl',
        url: act.targetUrl,
        pages: 1,
      });
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">
              Complete Bangladesh Question Bank Source Directory
            </h1>
            <p className="text-sm text-slate-500 mt-0.5">
              All verified SSC, HSC, Medical, Engineering, DU, RU/CU, Agri & GST portals and open
              datasets in one organized list. Click Scrape to collect straight into your spreadsheet.
            </p>
          </div>

          <button
            type="button"
            onClick={copyAllLinks}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
          >
            {copiedAll ? (
              <Check className="w-3.5 h-3.5 text-emerald-700" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>{copiedAll ? 'Copied All Links' : `Copy ${filtered.length} Source Links`}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedCategory('ALL')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors ${
              selectedCategory === 'ALL'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            All Tracks ({SOURCE_DIRECTORY.length})
          </button>
          {EXAM_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategory(cat.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                selectedCategory === cat.id
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {cat.shortLabel}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
          <div className="relative sm:col-span-2">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter sources by name, domain, exam, or URL..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
            />
          </div>

          <select
            value={selectedAccess}
            onChange={(e) => setSelectedAccess(e.target.value as SourceAccessType | 'ALL')}
            className="px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
          >
            <option value="ALL">All Access Types</option>
            <option value="open_dataset">Open Datasets (Hugging Face / GitHub)</option>
            <option value="sitemap_crawl">Sitemap + Fast HTML</option>
            <option value="fast_html">Fast Paginated HTML</option>
            <option value="ai_extract">AI Structured Parse</option>
            <option value="login_gated">Login / PDF OCR Only</option>
          </select>
        </div>
      </div>

      {/* Organized Spreadsheet-Style Source Registry Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="py-3 px-4 whitespace-nowrap">Source Name</th>
                <th className="py-3 px-3 whitespace-nowrap">Tracks</th>
                <th className="py-3 px-3 whitespace-nowrap">Access</th>
                <th className="py-3 px-3 whitespace-nowrap">Est. Volume</th>
                <th className="py-3 px-3 whitespace-nowrap">Direct URL</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((entry) => {
                const badge = ACCESS_LABELS[entry.access];
                return (
                  <tr key={entry.id} className="hover:bg-slate-50/70 transition-colors align-top">
                    <td className="py-3 px-4 min-w-[220px]">
                      <div className="font-semibold text-slate-900">{entry.name}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                        {entry.notes}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="flex flex-wrap gap-1 max-w-[160px]">
                        {entry.categories.map((c) => (
                          <span
                            key={c}
                            className="px-1.5 py-0.5 text-[10px] font-mono font-medium bg-slate-100 text-slate-700 rounded"
                          >
                            {c}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 text-[11px] font-medium border rounded-md ${badge.style}`}
                      >
                        {badge.label}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-800 whitespace-nowrap">
                      {entry.estimatedVolume}
                    </td>
                    <td className="py-3 px-3 max-w-[260px]">
                      <div className="flex items-center gap-1.5">
                        <a
                          href={entry.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-mono text-[11px] text-emerald-700 hover:underline truncate"
                          title={entry.url}
                        >
                          {entry.url}
                        </a>
                        <a
                          href={entry.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-slate-400 hover:text-slate-700 shrink-0"
                          title="Open in new tab"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => copySingle(entry)}
                          className="px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors"
                        >
                          {copiedId === entry.id ? 'Copied' : 'Copy'}
                        </button>
                        {entry.scrapeAction && (
                          <button
                            type="button"
                            onClick={() => triggerScrape(entry)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-md transition-colors ${
                              entry.access === 'login_gated'
                                ? 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                                : 'bg-emerald-700 text-white hover:bg-emerald-800'
                            }`}
                          >
                            <Play className="w-3 h-3" />
                            <span>
                              {entry.access === 'login_gated'
                                ? 'OCR / Paste'
                                : entry.access === 'open_dataset'
                                  ? 'Bulk Import'
                                  : 'Scrape'}
                            </span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
