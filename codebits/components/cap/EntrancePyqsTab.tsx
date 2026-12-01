"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import {
  FileText,
  Search,
  BookOpen,
  Calendar,
  Sparkles,
  HelpCircle,
  Eye,
  ArrowUpRight,
  ShieldCheck,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  LayoutGrid,
  List,
  Layers,
  CheckCircle2,
  FolderOpen,
} from "lucide-react";
import { BorderBeamPanel } from "@/components/ui/border-beam-panel";

interface EntrancePaperItem {
  _id: string;
  examType: "HSC" | "MHT-CET" | "JEE-MAIN" | "JEE-ADVANCED";
  subject: string;
  year: number;
  session?: string;
  shift?: string;
  examDate?: string;
  questionCount: number;
  maxMarks: number;
  pdfUrl: string;
  solutionPdfUrl?: string;
  hasSolutions: boolean;
  title: string;
  source?: string;
  view_count: number;
}

type ExamKey = "ALL" | "HSC" | "MHT-CET" | "JEE-MAIN" | "JEE-ADVANCED";
type GroupMode = "year" | "subject";
type ViewMode = "list" | "grid";

const EXAM_CONFIG: Record<
  ExamKey,
  {
    label: string;
    shortLabel: string;
    tagline: string;
    badgeBg: string;
    accentBorder: string;
  }
> = {
  ALL: {
    label: "All Exams",
    shortLabel: "All",
    tagline: "Complete 11th & 12th Archive",
    badgeBg: "bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] border-[var(--brand-primary)]/30",
    accentBorder: "border-[var(--brand-primary)]",
  },
  HSC: {
    label: "Maharashtra HSC",
    shortLabel: "HSC Board",
    tagline: "Class 12 State Board Papers",
    badgeBg: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30",
    accentBorder: "border-emerald-500/60",
  },
  "MHT-CET": {
    label: "MHT-CET",
    shortLabel: "MHT-CET",
    tagline: "State CET Cell (PCM & PCB)",
    badgeBg: "bg-amber-500/10 text-amber-400 border-amber-500/30",
    accentBorder: "border-amber-500/60",
  },
  "JEE-MAIN": {
    label: "JEE Main",
    shortLabel: "JEE Main",
    tagline: "NTA All-India Shifts",
    badgeBg: "bg-blue-500/10 text-blue-400 border-blue-500/30",
    accentBorder: "border-blue-500/60",
  },
  "JEE-ADVANCED": {
    label: "JEE Advanced",
    shortLabel: "JEE Adv",
    tagline: "IIT Joint Admission Board",
    badgeBg: "bg-purple-500/10 text-purple-400 border-purple-500/30",
    accentBorder: "border-purple-500/60",
  },
};

const SESSION_ORDER: Record<string, number> = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
};

function getExamBeamColors(examType: string): [string, string] {
  switch (examType) {
    case "HSC":
      return ["#00C269", "#34EE99"];
    case "MHT-CET":
      return ["#f59e0b", "#fbbf24"];
    case "JEE-MAIN":
      return ["#3b82f6", "#60a5fa"];
    case "JEE-ADVANCED":
      return ["#8b5cf6", "#c084fc"];
    default:
      return ["#00C269", "#34EE99"];
  }
}

function comparePapers(a: EntrancePaperItem, b: EntrancePaperItem): number {
  if (b.year !== a.year) return b.year - a.year;
  const sA = SESSION_ORDER[(a.session || "").toLowerCase()] || 99;
  const sB = SESSION_ORDER[(b.session || "").toLowerCase()] || 99;
  if (sA !== sB) return sA - sB;
  const shA = (a.shift || "").toLowerCase();
  const shB = (b.shift || "").toLowerCase();
  if (shA !== shB) return shA.localeCompare(shB);
  const subCmp = (a.subject || "").localeCompare(b.subject || "");
  if (subCmp !== 0) return subCmp;
  return (a.title || "").localeCompare(b.title || "");
}

export default function EntrancePyqsTab() {
  const [papers, setPapers] = useState<EntrancePaperItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedExam, setSelectedExam] = useState<ExamKey>("ALL");
  const [selectedSubject, setSelectedSubject] = useState<string>("ALL");
  const [selectedYear, setSelectedYear] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [solutionsOnly, setSolutionsOnly] = useState(false);

  const [groupMode, setGroupMode] = useState<GroupMode>("year");
  const [viewMode, setViewMode] = useState<ViewMode>("list");
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  useEffect(() => {
    async function fetchPapers() {
      try {
        setLoading(true);
        const res = await fetch("/api/entrance-papers");
        const json = await res.json();
        if (json.success) {
          setPapers(json.papers || []);
        } else {
          setError(json.error || "Failed to load papers");
        }
      } catch (err: any) {
        setError(err.message || "Failed to load papers");
      } finally {
        setLoading(false);
      }
    }
    fetchPapers();
  }, []);

  // Exam-level counts & year ranges
  const examMeta = useMemo(() => {
    const meta: Record<string, { count: number; minYear: number; maxYear: number; questions: number }> = {
      ALL: { count: papers.length, minYear: 9999, maxYear: 0, questions: 0 },
    };
    papers.forEach((p) => {
      meta.ALL.questions += p.questionCount || 0;
      if (p.year < meta.ALL.minYear) meta.ALL.minYear = p.year;
      if (p.year > meta.ALL.maxYear) meta.ALL.maxYear = p.year;

      if (!meta[p.examType]) {
        meta[p.examType] = { count: 0, minYear: 9999, maxYear: 0, questions: 0 };
      }
      meta[p.examType].count += 1;
      meta[p.examType].questions += p.questionCount || 0;
      if (p.year < meta[p.examType].minYear) meta[p.examType].minYear = p.year;
      if (p.year > meta[p.examType].maxYear) meta[p.examType].maxYear = p.year;
    });
    return meta;
  }, [papers]);

  // Subject counts within selected exam
  const subjectStats = useMemo(() => {
    const pool = selectedExam === "ALL" ? papers : papers.filter((p) => p.examType === selectedExam);
    const map = new Map<string, number>();
    pool.forEach((p) => {
      map.set(p.subject, (map.get(p.subject) || 0) + 1);
    });
    return Array.from(map.entries())
      .map(([subject, count]) => ({ subject, count }))
      .sort((a, b) => a.subject.localeCompare(b.subject));
  }, [papers, selectedExam]);

  const availableYears = useMemo(() => {
    const pool = papers.filter((p) => {
      if (selectedExam !== "ALL" && p.examType !== selectedExam) return false;
      if (selectedSubject !== "ALL" && p.subject !== selectedSubject) return false;
      return true;
    });
    return Array.from(new Set(pool.map((p) => p.year))).sort((a, b) => b - a);
  }, [papers, selectedExam, selectedSubject]);

  const totalQuestions = examMeta.ALL.questions;

  const yearCoverageLabel = useMemo(() => {
    if (papers.length === 0 || examMeta.ALL.maxYear === 0) return "2007 to 2026";
    return `${examMeta.ALL.minYear} to ${examMeta.ALL.maxYear}`;
  }, [papers.length, examMeta]);

  // Filtered and sorted papers
  const filteredPapers = useMemo(() => {
    return papers
      .filter((p) => {
        if (selectedExam !== "ALL" && p.examType !== selectedExam) return false;
        if (selectedSubject !== "ALL" && p.subject !== selectedSubject) return false;
        if (selectedYear !== "ALL" && p.year.toString() !== selectedYear) return false;
        if (solutionsOnly && !p.hasSolutions) return false;

        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          const matchTitle = p.title.toLowerCase().includes(q);
          const matchSub = p.subject.toLowerCase().includes(q);
          const matchSession = (p.session || "").toLowerCase().includes(q);
          const matchShift = (p.shift || "").toLowerCase().includes(q);
          const matchYear = p.year.toString().includes(q);
          const matchExam = p.examType.toLowerCase().includes(q);
          if (!matchTitle && !matchSub && !matchSession && !matchShift && !matchYear && !matchExam) {
            return false;
          }
        }

        return true;
      })
      .sort(comparePapers);
  }, [papers, selectedExam, selectedSubject, selectedYear, solutionsOnly, searchQuery]);

  // Grouped sections (ExamSIDE-style Year-wise or Subject-wise hierarchy)
  const groupedSections = useMemo(() => {
    const groups = new Map<string, EntrancePaperItem[]>();

    filteredPapers.forEach((paper) => {
      const key = groupMode === "year" ? String(paper.year) : paper.subject;
      const list = groups.get(key) || [];
      list.push(paper);
      groups.set(key, list);
    });

    const entries = Array.from(groups.entries());
    if (groupMode === "year") {
      entries.sort((a, b) => Number(b[0]) - Number(a[0]));
    } else {
      entries.sort((a, b) => a[0].localeCompare(b[0]));
    }

    return entries.map(([groupKey, items]) => ({
      key: groupKey,
      label: groupMode === "year" ? `${groupKey} Question Papers` : groupKey,
      items: items.sort(comparePapers),
      totalQuestions: items.reduce((acc, it) => acc + (it.questionCount || 0), 0),
      solvedCount: items.filter((it) => it.hasSolutions).length,
    }));
  }, [filteredPapers, groupMode]);

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const expandAll = () => setCollapsedGroups({});

  const collapseAll = () => {
    const next: Record<string, boolean> = {};
    groupedSections.forEach((g) => {
      next[g.key] = true;
    });
    setCollapsedGroups(next);
  };

  const resetAllFilters = () => {
    setSelectedExam("ALL");
    setSelectedSubject("ALL");
    setSelectedYear("ALL");
    setSearchQuery("");
    setSolutionsOnly(false);
  };

  const hasActiveFilters =
    selectedExam !== "ALL" ||
    selectedSubject !== "ALL" ||
    selectedYear !== "ALL" ||
    searchQuery.trim() !== "" ||
    solutionsOnly;

  return (
    <div className="w-full space-y-6">
      {/* Top Intelligence Stats Banner */}
      <div className="w-full grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)] flex flex-col justify-between">
          <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
            <BookOpen className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
            Total Papers
          </span>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl sm:text-3xl font-mono font-bold text-[var(--text-primary)]">
              {papers.length}
            </span>
            <span className="text-xs font-mono text-emerald-400">Indexed</span>
          </div>
        </div>

        <div className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)] flex flex-col justify-between">
          <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            Total PYQ Questions
          </span>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl sm:text-3xl font-mono font-bold text-[var(--text-primary)]">
              {totalQuestions.toLocaleString()}
            </span>
            <span className="text-xs font-mono text-[var(--text-secondary)]">Questions</span>
          </div>
        </div>

        <div className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)] flex flex-col justify-between">
          <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-blue-400" />
            Year Coverage
          </span>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-xl sm:text-2xl font-mono font-bold text-[var(--text-primary)]">
              {yearCoverageLabel}
            </span>
            <span className="text-xs font-mono text-[var(--text-secondary)]">Archive</span>
          </div>
        </div>

        <div className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)] flex flex-col justify-between">
          <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            Verification
          </span>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-xl sm:text-2xl font-mono font-bold text-emerald-400">
              100% Authentic
            </span>
            <span className="text-xs font-mono text-[var(--text-secondary)]">Verified</span>
          </div>
        </div>
      </div>

      {/* Step 1: ExamSIDE-style Exam Category Selector Cards */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <span className="text-[11px] font-mono uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
            1. Select Exam Stream
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="text-xs font-mono text-[var(--brand-primary)] hover:underline flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              Reset All
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {(["ALL", "HSC", "MHT-CET", "JEE-MAIN", "JEE-ADVANCED"] as const).map((key) => {
            const cfg = EXAM_CONFIG[key];
            const isSelected = selectedExam === key;
            const stats = examMeta[key] || { count: 0, minYear: 0, maxYear: 0, questions: 0 };
            const span =
              stats.count > 0 && stats.maxYear > 0
                ? stats.minYear === stats.maxYear
                  ? `${stats.maxYear}`
                  : `${stats.minYear} to ${stats.maxYear}`
                : "Archive";

            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setSelectedExam(key);
                  setSelectedSubject("ALL");
                  setSelectedYear("ALL");
                }}
                className={`text-left p-3.5 rounded-xl border transition-all flex flex-col justify-between gap-2 cursor-pointer ${
                  isSelected
                    ? `${cfg.accentBorder} bg-[var(--brand-primary)]/10 shadow-sm`
                    : "border-[var(--border-subtle)] bg-[var(--surface-base)] hover:border-[var(--border-strong)]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm font-display font-bold text-[var(--text-primary)]">
                    {cfg.label}
                  </span>
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono ${
                      isSelected
                        ? "bg-[var(--brand-primary)] text-black font-bold"
                        : "bg-[var(--bg-base)] text-[var(--text-muted)]"
                    }`}
                  >
                    {stats.count}
                  </span>
                </div>
                <div className="space-y-0.5">
                  <p className="text-[11px] font-mono text-[var(--text-secondary)] line-clamp-1">
                    {cfg.tagline}
                  </p>
                  <p className="text-[10px] font-mono text-[var(--text-muted)]">
                    {span}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Step 2: Subject-Wise Pills (ExamSIDE Subject Segregation) */}
      <div className="space-y-2.5">
        <span className="text-[11px] font-mono uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5 px-1">
          <FolderOpen className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
          2. Filter by Subject ({subjectStats.length})
        </span>

        <div className="w-full flex items-center gap-2 overflow-x-auto pb-2 border-b border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={() => {
              setSelectedSubject("ALL");
              setSelectedYear("ALL");
            }}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-mono font-semibold transition-all border shrink-0 cursor-pointer ${
              selectedSubject === "ALL"
                ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/15 text-[var(--text-primary)]"
                : "border-[var(--border-subtle)] bg-[var(--surface-base)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <span>All Subjects</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-base)] text-[var(--text-muted)]">
              {selectedExam === "ALL" ? papers.length : examMeta[selectedExam]?.count || 0}
            </span>
          </button>

          {subjectStats.map(({ subject, count }) => {
            const isSelected = selectedSubject === subject;
            return (
              <button
                key={subject}
                type="button"
                onClick={() => {
                  setSelectedSubject(subject);
                  setSelectedYear("ALL");
                }}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-mono font-semibold transition-all border shrink-0 cursor-pointer ${
                  isSelected
                    ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/15 text-[var(--text-primary)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface-base)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span>{subject}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded ${
                    isSelected
                      ? "bg-[var(--brand-primary)] text-black font-bold"
                      : "bg-[var(--bg-base)] text-[var(--text-muted)]"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Step 3: Search, Year Quick-Filter & Group/View Controls */}
      <div className="w-full p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)] flex flex-col gap-3">
        <div className="flex flex-col lg:flex-row items-center gap-3">
          {/* Search Input */}
          <div className="relative flex-1 w-full">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by subject, year, session, shift (e.g. Physics, January, Shift 1)..."
              className="w-full pl-9 pr-4 py-2 text-xs font-mono rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)] transition-all"
            />
          </div>

          {/* Year Filter */}
          <div className="w-full lg:w-36">
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)] transition-all"
            >
              <option value="ALL">All Years ({availableYears.length})</option>
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>

          {/* Solutions Toggle */}
          <label className="flex items-center gap-2 cursor-pointer select-none text-xs font-mono text-[var(--text-secondary)] whitespace-nowrap px-2">
            <input
              type="checkbox"
              checked={solutionsOnly}
              onChange={(e) => setSolutionsOnly(e.target.checked)}
              className="rounded border-[var(--border-subtle)] bg-[var(--bg-base)] text-[var(--brand-primary)] focus:ring-0"
            />
            <span>Solutions Only</span>
          </label>

          {/* Group Mode Toggle (By Year vs By Subject) */}
          <div className="flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-base)] p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setGroupMode("year")}
              className={`px-2.5 py-1.5 rounded-md text-[11px] font-mono font-semibold transition-all cursor-pointer ${
                groupMode === "year"
                  ? "bg-[var(--brand-primary)] text-black"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              Sort by Year
            </button>
            <button
              type="button"
              onClick={() => setGroupMode("subject")}
              className={`px-2.5 py-1.5 rounded-md text-[11px] font-mono font-semibold transition-all cursor-pointer ${
                groupMode === "subject"
                  ? "bg-[var(--brand-primary)] text-black"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              Sort by Subject
            </button>
          </div>

          {/* Layout Toggle (Structured List vs Cards Grid) */}
          <div className="flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-base)] p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setViewMode("list")}
              title="Structured List View"
              className={`p-1.5 rounded-md transition-all cursor-pointer ${
                viewMode === "list"
                  ? "bg-[var(--brand-primary)] text-black"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <List className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              title="Cards Grid View"
              className={`p-1.5 rounded-md transition-all cursor-pointer ${
                viewMode === "grid"
                  ? "bg-[var(--brand-primary)] text-black"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Quick Year Pills */}
        {availableYears.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pt-1 border-t border-[var(--border-subtle)]/60">
            <span className="text-[10px] font-mono uppercase text-[var(--text-muted)] mr-1 shrink-0">
              Year:
            </span>
            <button
              type="button"
              onClick={() => setSelectedYear("ALL")}
              className={`px-2.5 py-1 rounded text-[11px] font-mono transition-all shrink-0 cursor-pointer ${
                selectedYear === "ALL"
                  ? "bg-[var(--brand-primary)] text-black font-bold"
                  : "bg-[var(--bg-base)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)]"
              }`}
            >
              All
            </button>
            {availableYears.map((yr) => (
              <button
                key={yr}
                type="button"
                onClick={() => setSelectedYear(yr.toString())}
                className={`px-2.5 py-1 rounded text-[11px] font-mono transition-all shrink-0 cursor-pointer ${
                  selectedYear === yr.toString()
                    ? "bg-[var(--brand-primary)] text-black font-bold"
                    : "bg-[var(--bg-base)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)]"
                }`}
              >
                {yr}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Breadcrumb & Group Expand/Collapse Summary */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-[var(--text-muted)] px-1">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span>
            Showing <strong className="text-[var(--text-primary)]">{filteredPapers.length}</strong> of{" "}
            {papers.length} papers across{" "}
            <strong className="text-[var(--text-primary)]">{groupedSections.length}</strong>{" "}
            {groupMode === "year" ? "years" : "subjects"}
          </span>
        </div>

        {groupedSections.length > 1 && (
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={expandAll}
              className="text-[11px] font-mono text-[var(--text-secondary)] hover:text-[var(--brand-primary)] cursor-pointer"
            >
              Expand All
            </button>
            <span className="text-[var(--border-subtle)]">|</span>
            <button
              type="button"
              onClick={collapseAll}
              className="text-[11px] font-mono text-[var(--text-secondary)] hover:text-[var(--brand-primary)] cursor-pointer"
            >
              Collapse All
            </button>
          </div>
        )}
      </div>

      {/* Loading, Error & Empty States */}
      {loading ? (
        <div className="w-full py-20 flex flex-col items-center justify-center gap-3 text-center">
          <RefreshCw className="w-6 h-6 text-[var(--brand-primary)] animate-spin" />
          <span className="text-xs font-mono text-[var(--text-muted)] uppercase tracking-wider">
            Loading 11th &amp; 12th Question Papers...
          </span>
        </div>
      ) : error ? (
        <div className="w-full py-12 px-4 rounded-xl border border-red-500/30 bg-red-500/5 text-center text-xs font-mono text-red-400">
          {error}
        </div>
      ) : filteredPapers.length === 0 ? (
        <div className="w-full py-16 px-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)] text-center flex flex-col items-center gap-2">
          <FileText className="w-10 h-10 text-[var(--text-muted)] stroke-1" />
          <h3 className="text-sm font-mono font-bold text-[var(--text-primary)]">
            No Question Papers Found
          </h3>
          <p className="text-xs font-mono text-[var(--text-secondary)] max-w-md">
            Try adjusting your search query, exam category, or subject filter to find relevant PYQs.
          </p>
        </div>
      ) : (
        /* ExamSIDE-style Grouped Accordion Sections */
        <div className="space-y-4">
          {groupedSections.map((group) => {
            const isCollapsed = !!collapsedGroups[group.key];

            return (
              <div
                key={group.key}
                className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-base)] overflow-hidden shadow-xs"
              >
                {/* Section Header */}
                <button
                  type="button"
                  onClick={() => toggleGroup(group.key)}
                  className="w-full px-4 sm:px-5 py-3.5 bg-[var(--surface-elevated)]/60 hover:bg-[var(--surface-elevated)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    {isCollapsed ? (
                      <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
                    )}
                    <h3 className="text-sm sm:text-base font-display font-bold text-[var(--text-primary)]">
                      {group.label}
                    </h3>
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-[var(--brand-primary)]/15 text-[var(--brand-primary)] font-bold">
                      {group.items.length} {group.items.length === 1 ? "Paper" : "Papers"}
                    </span>
                  </div>

                  <div className="flex items-center gap-3 text-[11px] font-mono text-[var(--text-muted)]">
                    <span className="hidden sm:inline">
                      <strong className="text-[var(--text-primary)]">
                        {group.totalQuestions.toLocaleString()}
                      </strong>{" "}
                      Qs
                    </span>
                    {group.solvedCount > 0 && (
                      <span className="flex items-center gap-1 text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{group.solvedCount} Solved</span>
                      </span>
                    )}
                  </div>
                </button>

                {/* Group Body */}
                {!isCollapsed && (
                  <div className="p-3 sm:p-4">
                    {viewMode === "list" ? (
                      /* ExamSIDE-style Clean Structured Rows */
                      <div className="divide-y divide-[var(--border-subtle)]/70 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-base)]/40 overflow-hidden">
                        {group.items.map((paper) => {
                          const examCfg = EXAM_CONFIG[paper.examType] || EXAM_CONFIG.ALL;

                          return (
                            <div
                              key={paper._id}
                              className="p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[var(--surface-elevated)]/40 transition-colors"
                            >
                              <div className="space-y-1.5 min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span
                                    className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border uppercase tracking-wider ${examCfg.badgeBg}`}
                                  >
                                    {examCfg.shortLabel}
                                  </span>
                                  <span className="text-xs font-mono font-bold text-[var(--text-primary)]">
                                    {paper.year}
                                  </span>
                                  <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[var(--surface-base)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                                    {paper.subject}
                                  </span>
                                  {paper.session && (
                                    <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[var(--surface-base)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                                      {paper.session}
                                    </span>
                                  )}
                                  {paper.shift && (
                                    <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[var(--surface-base)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                                      {paper.shift}
                                    </span>
                                  )}
                                  {paper.hasSolutions && (
                                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-medium">
                                      Soln Included
                                    </span>
                                  )}
                                </div>

                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                                  <h4 className="text-sm font-display font-semibold text-[var(--text-primary)] truncate">
                                    {paper.title}
                                  </h4>
                                  <div className="flex items-center gap-3 text-[11px] font-mono text-[var(--text-muted)] shrink-0">
                                    <span>
                                      <strong className="text-[var(--text-primary)]">
                                        {paper.questionCount}
                                      </strong>{" "}
                                      Qs
                                    </span>
                                    {paper.maxMarks > 0 && (
                                      <span>
                                        Marks:{" "}
                                        <strong className="text-[var(--text-primary)]">
                                          {paper.maxMarks}
                                        </strong>
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <Link
                                  href={`/viewer/${paper._id}`}
                                  className="flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-mono font-semibold bg-[var(--brand-primary)] text-black hover:opacity-90 transition-opacity"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>View Paper</span>
                                </Link>
                                <a
                                  href={`/api/resources/${paper._id}/file`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-mono font-semibold bg-[var(--surface-base)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-all"
                                >
                                  <ArrowUpRight className="w-3.5 h-3.5" />
                                  <span>PDF</span>
                                </a>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      /* Cards Grid View */
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {group.items.map((paper, index) => {
                          const examCfg = EXAM_CONFIG[paper.examType] || EXAM_CONFIG.ALL;

                          return (
                            <BorderBeamPanel
                              key={paper._id}
                              beams={2}
                              colors={getExamBeamColors(paper.examType)}
                              thickness={1.5}
                              radius={16}
                              glow={true}
                              idleSpeed={38}
                              hoverSpeed={220}
                              seed={index + 1}
                              className="group p-5 border border-[var(--border-subtle)] bg-[var(--bg-base)]/60 hover:border-[var(--border-strong)] transition-all flex flex-col justify-between gap-4 shadow-sm"
                            >
                              <div className="space-y-2.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span
                                    className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border uppercase tracking-wider ${examCfg.badgeBg}`}
                                  >
                                    {paper.examType}
                                  </span>

                                  <div className="flex items-center gap-1.5">
                                    {paper.hasSolutions && (
                                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-medium">
                                        Soln Included
                                      </span>
                                    )}
                                    <span className="text-xs font-mono font-bold text-[var(--text-primary)]">
                                      {paper.year}
                                    </span>
                                  </div>
                                </div>

                                <h3 className="text-base font-display font-bold text-[var(--text-primary)] group-hover:text-[var(--brand-primary)] transition-colors line-clamp-2 leading-tight">
                                  {paper.title}
                                </h3>

                                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[var(--text-secondary)]">
                                  <span className="bg-[var(--surface-base)] px-2 py-0.5 rounded border border-[var(--border-subtle)]">
                                    {paper.subject}
                                  </span>
                                  {paper.session && (
                                    <span className="bg-[var(--surface-base)] px-2 py-0.5 rounded border border-[var(--border-subtle)]">
                                      {paper.session}
                                    </span>
                                  )}
                                  {paper.shift && (
                                    <span className="bg-[var(--surface-base)] px-2 py-0.5 rounded border border-[var(--border-subtle)]">
                                      {paper.shift}
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="pt-3 border-t border-[var(--border-subtle)] space-y-3">
                                <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-muted)]">
                                  <span className="flex items-center gap-1">
                                    <HelpCircle className="w-3 h-3 text-[var(--brand-primary)]" />
                                    <strong className="text-[var(--text-primary)]">
                                      {paper.questionCount}
                                    </strong>{" "}
                                    Questions
                                  </span>
                                  {paper.maxMarks > 0 && (
                                    <span>
                                      Marks:{" "}
                                      <strong className="text-[var(--text-primary)]">
                                        {paper.maxMarks}
                                      </strong>
                                    </span>
                                  )}
                                </div>

                                <div className="grid grid-cols-2 gap-2">
                                  <Link
                                    href={`/viewer/${paper._id}`}
                                    className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-mono font-semibold bg-[var(--brand-primary)] text-black hover:opacity-90 transition-opacity"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                    <span>View Paper</span>
                                  </Link>

                                  <a
                                    href={`/api/resources/${paper._id}/file`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-mono font-semibold bg-[var(--surface-base)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-all"
                                  >
                                    <ArrowUpRight className="w-3.5 h-3.5" />
                                    <span>Direct PDF</span>
                                  </a>
                                </div>
                              </div>
                            </BorderBeamPanel>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
