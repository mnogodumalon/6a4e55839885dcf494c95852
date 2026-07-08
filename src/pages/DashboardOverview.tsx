import { useDashboardData } from '@/hooks/useDashboardData';
import { enrichWartungsprotokolle } from '@/lib/enrich';
import type { EnrichedWartungsprotokolle } from '@/types/enriched';
import { APP_IDS, LOOKUP_OPTIONS } from '@/types/app';
import { LivingAppsService } from '@/services/livingAppsService';
import { formatDate, formatCurrency, lookupKey } from '@/lib/formatters';
import { useClock, gruss, namen, undoToast } from '@/lib/polish';
import { useState, useMemo } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import {
  IconAlertCircle,
  IconTool,
  IconRefresh,
  IconCheck,
  IconAlertTriangle,
  IconClipboardCheck,
  IconClock,
  IconCircleCheck,
  IconPlus,
  IconBuildingFactory,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { DashboardGrid } from '@/components/DashboardGrid';
import { HeroBanner } from '@/components/HeroBanner';
import { StatStrip, StatStripItem } from '@/components/StatCard';
import { WorkList } from '@/components/WorkList';
import {
  KanbanWidget,
  KanbanSkeleton,
  KanbanError,
  type KanbanCard,
  type KanbanColumn,
  type KanbanTone,
} from '@/components/widgets/KanbanWidget';
import {
  RecordOverlay,
  RecordHeader,
  RecordSection,
  RecordField,
  RecordAttachments,
  useRecordOverlayStack,
} from '@/components/widgets/RecordView';
import { WartungsprotokolleDialog } from '@/components/dialogs/WartungsprotokolleDialog';
import { AI_PHOTO_SCAN, AI_PHOTO_LOCATION } from '@/config/ai-features';

const APPGROUP_ID = '6a4e55839885dcf494c95852';
const REPAIR_ENDPOINT = '/claude/build/repair';

// Kanban columns from schema — all four statuses declared
const COLUMNS: KanbanColumn[] = (LOOKUP_OPTIONS['wartungsprotokolle']?.['status'] ?? []).map(o => ({
  key: o.key,
  label: o.label,
}));

function toneForStatus(status: string | undefined): KanbanTone {
  if (status === 'ueberfaellig') return 'destructive';
  if (status === 'in_bearbeitung') return 'primary';
  if (status === 'erledigt') return 'success';
  return 'default'; // offen
}

export default function DashboardOverview() {
  const {
    wartungsarten,
    wartungsprotokolle,
    setWartungsprotokolle,
    wartungsartenMap,
    loading,
    error,
    fetchAll,
  } = useDashboardData();

  const clock = useClock();

  const enrichedProtokolle = useMemo(
    () => enrichWartungsprotokolle(wartungsprotokolle, { wartungsartenMap }),
    [wartungsprotokolle, wartungsartenMap],
  );

  // Filter state — KPI strip filters
  const [statusFilter, setStatusFilter] = useState<string | null>(null);

  // Dialog state
  const [createOpen, setCreateOpen] = useState(false);
  const [createDefaults, setCreateDefaults] = useState<Record<string, unknown>>({});
  const [editRecord, setEditRecord] = useState<EnrichedWartungsprotokolle | null>(null);

  const overlay = useRecordOverlayStack<{ type: string; id: string }>();

  // KPI counts
  const ueberfaellig = useMemo(
    () => enrichedProtokolle.filter(r => lookupKey(r.fields.status) === 'ueberfaellig'),
    [enrichedProtokolle],
  );
  const offen = useMemo(
    () => enrichedProtokolle.filter(r => lookupKey(r.fields.status) === 'offen'),
    [enrichedProtokolle],
  );
  const inBearbeitung = useMemo(
    () => enrichedProtokolle.filter(r => lookupKey(r.fields.status) === 'in_bearbeitung'),
    [enrichedProtokolle],
  );
  const erledigt = useMemo(
    () => enrichedProtokolle.filter(r => lookupKey(r.fields.status) === 'erledigt'),
    [enrichedProtokolle],
  );

  // Filtered cards for Kanban
  const filteredProtokolle = useMemo(
    () =>
      statusFilter
        ? enrichedProtokolle.filter(r => lookupKey(r.fields.status) === statusFilter)
        : enrichedProtokolle,
    [enrichedProtokolle, statusFilter],
  );

  const cards = useMemo<KanbanCard[]>(
    () =>
      filteredProtokolle.map(r => {
        const status = lookupKey(r.fields.status) ?? 'offen';
        return {
          id: `protokoll:${r.record_id}`,
          column: status,
          title: r.fields.bezeichnung ?? 'Ohne Bezeichnung',
          subtitle: r.fields.fahrzeug_objekt
            ? `${r.fields.fahrzeug_objekt}${r.wartungsartName ? ' · ' + r.wartungsartName : ''}`
            : r.wartungsartName || undefined,
          tone: toneForStatus(status),
        };
      }),
    [filteredProtokolle],
  );

  // Shared advance helper: move to next status
  function nextStatus(current: string | undefined): string {
    if (current === 'offen') return 'in_bearbeitung';
    if (current === 'in_bearbeitung') return 'erledigt';
    if (current === 'ueberfaellig') return 'in_bearbeitung';
    return 'erledigt';
  }

  async function advanceStatus(r: EnrichedWartungsprotokolle) {
    const current = lookupKey(r.fields.status);
    const next = nextStatus(current);
    const before = lookupKey(r.fields.status);
    // Optimistic
    setWartungsprotokolle(prev =>
      prev.map(p =>
        p.record_id === r.record_id
          ? { ...p, fields: { ...p.fields, status: { key: next, label: next } } }
          : p,
      ),
    );
    undoToast(
      `Status von "${r.fields.bezeichnung ?? 'Eintrag'}" geändert`,
      async () => {
        setWartungsprotokolle(prev =>
          prev.map(p =>
            p.record_id === r.record_id
              ? { ...p, fields: { ...p.fields, status: { key: before ?? 'offen', label: before ?? 'offen' } } }
              : p,
          ),
        );
        try {
          await LivingAppsService.updateWartungsprotokolleEntry(r.record_id, {
            status: before ?? 'offen',
          });
        } catch {
          await fetchAll();
        }
      },
    );
    try {
      await LivingAppsService.updateWartungsprotokolleEntry(r.record_id, { status: next });
    } catch {
      await fetchAll();
    }
  }

  async function moveCard(cardId: string, newColumn: string) {
    const rid = cardId.split(':')[1];
    if (!rid) return;
    const r = wartungsprotokolle.find(p => p.record_id === rid);
    if (!r) return;
    const before = lookupKey(r.fields.status);
    // Optimistic
    setWartungsprotokolle(prev =>
      prev.map(p =>
        p.record_id === rid
          ? { ...p, fields: { ...p.fields, status: { key: newColumn, label: newColumn } } }
          : p,
      ),
    );
    undoToast(
      `Status geändert`,
      async () => {
        setWartungsprotokolle(prev =>
          prev.map(p =>
            p.record_id === rid
              ? { ...p, fields: { ...p.fields, status: { key: before ?? 'offen', label: before ?? 'offen' } } }
              : p,
          ),
        );
        try {
          await LivingAppsService.updateWartungsprotokolleEntry(rid, { status: before ?? 'offen' });
        } catch {
          await fetchAll();
        }
      },
    );
    try {
      await LivingAppsService.updateWartungsprotokolleEntry(rid, { status: newColumn });
    } catch {
      await fetchAll();
    }
  }

  // ALL hooks above early returns ↑

  if (loading) return <DashboardSkeleton />;
  if (error) return <DashboardError error={error} onRetry={fetchAll} />;

  const currentOverlay =
    overlay.top
      ? enrichedProtokolle.find(r => r.record_id === overlay.top!.id)
      : undefined;

  // Context line
  const ueberfaelligNamen = ueberfaellig.map(r => r.fields.fahrzeug_objekt ?? r.fields.bezeichnung ?? '');
  const contextLine =
    ueberfaellig.length > 0
      ? `${namen(ueberfaelligNamen)} ${ueberfaellig.length === 1 ? 'ist überfällig' : 'sind überfällig'} — sofort handeln.`
      : inBearbeitung.length > 0
      ? `${inBearbeitung.length} Wartung${inBearbeitung.length === 1 ? ' ist' : 'en sind'} aktuell in Bearbeitung.`
      : offen.length > 0
      ? `${offen.length} offene Wartung${offen.length === 1 ? '' : 'en'} warten auf Bearbeitung.`
      : 'Alle Wartungen erledigt — alles im grünen Bereich.';

  // Aside 1: Überfällig + offen (dringende Liste)
  const dringendeItems = [...ueberfaellig, ...offen]
    .sort((a, b) => {
      const da = a.fields.faelligkeitsdatum ?? '';
      const db = b.fields.faelligkeitsdatum ?? '';
      return da.localeCompare(db);
    })
    .map(r => {
      const st = lookupKey(r.fields.status);
      const isUeberf = st === 'ueberfaellig';
      return {
        id: r.record_id,
        title: r.fields.bezeichnung ?? 'Ohne Bezeichnung',
        secondLine: (
          <>
            <span className={isUeberf ? 'font-medium text-destructive' : 'text-muted-foreground'}>
              {isUeberf ? 'Überfällig' : 'Offen'}
            </span>
            {r.fields.faelligkeitsdatum && (
              <span className="text-muted-foreground"> · fällig {formatDate(r.fields.faelligkeitsdatum)}</span>
            )}
            {r.fields.fahrzeug_objekt && (
              <span className="text-muted-foreground"> · {r.fields.fahrzeug_objekt}</span>
            )}
          </>
        ),
        action: {
          label: st === 'ueberfaellig' ? 'In Arbeit' : '▶ Starten',
          onClick: () => void advanceStatus(r),
        },
      };
    });

  // Aside 2: In Bearbeitung — aktuell laufende Wartungen
  const laufendeItems = inBearbeitung.map(r => ({
    id: r.record_id,
    title: r.fields.bezeichnung ?? 'Ohne Bezeichnung',
    secondLine: (
      <>
        <span className="font-medium text-primary">In Bearbeitung</span>
        {r.fields.werkstatt && (
          <span className="text-muted-foreground"> · {r.fields.werkstatt}</span>
        )}
        {r.fields.durchfuehrungsdatum && (
          <span className="text-muted-foreground"> · seit {formatDate(r.fields.durchfuehrungsdatum)}</span>
        )}
      </>
    ),
    action: {
      label: '✓ Erledigt',
      onClick: () => void advanceStatus(r),
    },
  }));

  const gesamtKosten = erledigt.reduce((sum, r) => sum + (r.fields.kosten ?? 0), 0);

  const emptyDashboard = wartungsprotokolle.length === 0;

  return (
    <>
      {/* Page header */}
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-foreground">{gruss(clock)}</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">{contextLine}</p>
        </div>
        <Button
          size="sm"
          onClick={() => {
            setCreateDefaults({ status: 'offen' });
            setCreateOpen(true);
          }}
        >
          <IconPlus size={16} className="mr-1 shrink-0" />
          Neue Wartung
        </Button>
      </div>

      {emptyDashboard ? (
        <div className="flex flex-col items-center justify-center py-24 gap-4">
          <IconBuildingFactory size={48} className="text-muted-foreground" stroke={1.5} />
          <div className="text-center">
            <h3 className="font-semibold text-foreground mb-1">Noch keine Wartungen erfasst</h3>
            <p className="text-sm text-muted-foreground max-w-xs">
              Erfasse deine erste Wartung und behalte den Überblick über alle Fahrzeuge und Objekte.
            </p>
          </div>
          <Button
            onClick={() => {
              setCreateDefaults({ status: 'offen' });
              setCreateOpen(true);
            }}
          >
            <IconPlus size={16} className="mr-1 shrink-0" />
            Erste Wartung anlegen
          </Button>
        </div>
      ) : (
        <DashboardGrid
          variant="wide"
          hero={
            ueberfaellig.length > 0 ? (
              <HeroBanner
                icon={<IconAlertTriangle size={18} />}
                tone="destructive"
                action={{
                  label: 'In Bearbeitung setzen',
                  onClick: () => void advanceStatus(ueberfaellig[0]),
                }}
              >
                <b>{namen(ueberfaelligNamen)}</b>{' '}
                {ueberfaellig.length === 1 ? 'ist überfällig' : 'sind überfällig'}
                {ueberfaellig[0].fields.faelligkeitsdatum
                  ? ` — fällig war ${formatDate(ueberfaellig[0].fields.faelligkeitsdatum)}`
                  : ''}.
              </HeroBanner>
            ) : undefined
          }
          kpis={
            <StatStrip>
              <StatStripItem
                title="Überfällig"
                value={ueberfaellig.length}
                icon={<IconAlertTriangle size={18} />}
                tone={ueberfaellig.length > 0 ? 'destructive' : 'default'}
                onClick={() => setStatusFilter(f => (f === 'ueberfaellig' ? null : 'ueberfaellig'))}
                active={statusFilter === 'ueberfaellig'}
              />
              <StatStripItem
                title="Offen"
                value={offen.length}
                icon={<IconClock size={18} />}
                tone={offen.length > 0 ? 'warning' : 'default'}
                onClick={() => setStatusFilter(f => (f === 'offen' ? null : 'offen'))}
                active={statusFilter === 'offen'}
              />
              <StatStripItem
                title="In Bearbeitung"
                value={inBearbeitung.length}
                icon={<IconTool size={18} />}
                tone={inBearbeitung.length > 0 ? 'primary' : 'default'}
                onClick={() => setStatusFilter(f => (f === 'in_bearbeitung' ? null : 'in_bearbeitung'))}
                active={statusFilter === 'in_bearbeitung'}
              />
              <StatStripItem
                title="Erledigt"
                value={erledigt.length}
                icon={<IconCircleCheck size={18} />}
                tone={erledigt.length > 0 ? 'success' : 'default'}
                onClick={() => setStatusFilter(f => (f === 'erledigt' ? null : 'erledigt'))}
                active={statusFilter === 'erledigt'}
              />
              <StatStripItem
                title="Kosten (erledigt)"
                value={formatCurrency(gesamtKosten)}
                icon={<IconClipboardCheck size={18} />}
              />
            </StatStrip>
          }
          primary={
            <KanbanWidget
              cards={cards}
              columns={COLUMNS}
              defaultCollapsed={['erledigt']}
              onCardClick={card => overlay.replace({ type: 'protokoll', id: card.id.split(':')[1] ?? '' })}
              onCardMove={moveCard}
              onAddCard={column => {
                setCreateDefaults({ status: column });
                setCreateOpen(true);
              }}
            />
          }
          aside={
            <>
              <WorkList
                title="Dringend & Offen"
                icon={<IconAlertTriangle size={16} className="text-destructive shrink-0" />}
                items={dringendeItems}
                onItemClick={id => overlay.replace({ type: 'protokoll', id })}
                empty={{
                  text: 'Keine überfälligen oder offenen Wartungen — alles im Zeitplan.',
                  action: {
                    label: 'Wartung anlegen',
                    onClick: () => {
                      setCreateDefaults({ status: 'offen' });
                      setCreateOpen(true);
                    },
                  },
                }}
              />
              <WorkList
                title="In Bearbeitung"
                icon={<IconTool size={16} className="text-primary shrink-0" />}
                items={laufendeItems}
                onItemClick={id => overlay.replace({ type: 'protokoll', id })}
                empty={{
                  text: 'Gerade keine Wartungen in Bearbeitung.',
                }}
              />
            </>
          }
        />
      )}

      {/* Record overlay */}
      <RecordOverlay
        open={overlay.open}
        onClose={overlay.close}
        onEdit={
          currentOverlay
            ? () => {
                setEditRecord(currentOverlay);
                overlay.close();
              }
            : undefined
        }
        footer={
          currentOverlay &&
          lookupKey(currentOverlay.fields.status) !== 'erledigt' ? (
            <button
              type="button"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
              onClick={() => {
                if (currentOverlay) {
                  void advanceStatus(currentOverlay);
                  overlay.close();
                }
              }}
            >
              <IconCheck size={16} className="shrink-0" />
              {lookupKey(currentOverlay.fields.status) === 'ueberfaellig' ||
              lookupKey(currentOverlay.fields.status) === 'offen'
                ? 'In Bearbeitung setzen'
                : 'Als erledigt markieren'}
            </button>
          ) : undefined
        }
        ariaLabel="Wartungsprotokoll"
      >
        {currentOverlay && (
          <>
            <RecordHeader
              title={currentOverlay.fields.bezeichnung ?? 'Ohne Bezeichnung'}
              subtitle={currentOverlay.fields.fahrzeug_objekt}
              badges={
                currentOverlay.fields.status
                  ? [
                      <span
                        key="status"
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          lookupKey(currentOverlay.fields.status) === 'ueberfaellig'
                            ? 'bg-destructive/10 text-destructive'
                            : lookupKey(currentOverlay.fields.status) === 'erledigt'
                            ? 'bg-emerald-100 text-emerald-700'
                            : lookupKey(currentOverlay.fields.status) === 'in_bearbeitung'
                            ? 'bg-primary/10 text-primary'
                            : 'bg-muted text-muted-foreground'
                        }`}
                      >
                        {currentOverlay.fields.status?.label}
                      </span>,
                    ]
                  : undefined
              }
            />
            <RecordSection title="Wartungsdetails" cols={2}>
              <RecordField label="Wartungsart" value={currentOverlay.wartungsartName || '—'} />
              <RecordField label="Fahrzeug / Objekt" value={currentOverlay.fields.fahrzeug_objekt} />
              <RecordField
                label="Fälligkeitsdatum"
                value={currentOverlay.fields.faelligkeitsdatum}
                format="date"
              />
              <RecordField
                label="Durchführungsdatum"
                value={currentOverlay.fields.durchfuehrungsdatum}
                format="date"
              />
            </RecordSection>
            <RecordSection title="Kosten & Werkstatt" cols={2}>
              <RecordField
                label="Kosten"
                value={
                  currentOverlay.fields.kosten != null
                    ? formatCurrency(currentOverlay.fields.kosten)
                    : undefined
                }
              />
              <RecordField label="Werkstatt" value={currentOverlay.fields.werkstatt} />
            </RecordSection>
            {currentOverlay.fields.notizen && (
              <RecordSection title="Notizen">
                <RecordField label="" value={currentOverlay.fields.notizen} format="longtext" />
              </RecordSection>
            )}
            <RecordAttachments
              appId={APP_IDS.WARTUNGSPROTOKOLLE}
              recordId={currentOverlay.record_id}
            />
          </>
        )}
      </RecordOverlay>

      {/* Create dialog */}
      <WartungsprotokolleDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onSubmit={async fields => {
          await LivingAppsService.createWartungsprotokolleEntry(fields);
          fetchAll();
        }}
        defaultValues={createDefaults}
        wartungsartenList={wartungsarten}
        enablePhotoScan={AI_PHOTO_SCAN['Wartungsprotokolle']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Wartungsprotokolle']}
      />

      {/* Edit dialog */}
      {editRecord && (
        <WartungsprotokolleDialog
          open={!!editRecord}
          onClose={() => setEditRecord(null)}
          onSubmit={async fields => {
            await LivingAppsService.updateWartungsprotokolleEntry(editRecord.record_id, fields);
            fetchAll();
          }}
          defaultValues={editRecord.fields}
          recordId={editRecord.record_id}
          wartungsartenList={wartungsarten}
          enablePhotoScan={AI_PHOTO_SCAN['Wartungsprotokolle']}
          enablePhotoLocation={AI_PHOTO_LOCATION['Wartungsprotokolle']}
        />
      )}
    </>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-9 w-36" />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[...Array(4)].map((_, i) => (
          <Skeleton key={i} className="h-24 rounded-2xl" />
        ))}
      </div>
      <Skeleton className="h-64 rounded-2xl" />
    </div>
  );
}

function DashboardError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const [repairing, setRepairing] = useState(false);
  const [repairStatus, setRepairStatus] = useState('');
  const [repairDone, setRepairDone] = useState(false);
  const [repairFailed, setRepairFailed] = useState(false);

  const handleRepair = async () => {
    setRepairing(true);
    setRepairStatus('Reparatur wird gestartet...');
    setRepairFailed(false);

    const errorContext = JSON.stringify({
      type: 'data_loading',
      message: error.message,
      stack: (error.stack ?? '').split('\n').slice(0, 10).join('\n'),
      url: window.location.href,
    });

    try {
      const resp = await fetch(REPAIR_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ appgroup_id: APPGROUP_ID, error_context: errorContext }),
      });

      if (!resp.ok || !resp.body) {
        setRepairing(false);
        setRepairFailed(true);
        return;
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const raw of lines) {
          const line = raw.trim();
          if (!line.startsWith('data: ')) continue;
          const content = line.slice(6);
          if (content.startsWith('[STATUS]')) {
            setRepairStatus(content.replace(/^\[STATUS]\s*/, ''));
          }
          if (content.startsWith('[DONE]')) {
            setRepairDone(true);
            setRepairing(false);
          }
          if (content.startsWith('[ERROR]') && !content.includes('Dashboard-Links')) {
            setRepairFailed(true);
          }
        }
      }
    } catch {
      setRepairing(false);
      setRepairFailed(true);
    }
  };

  if (repairDone) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-4">
        <div className="w-12 h-12 rounded-2xl bg-green-500/10 flex items-center justify-center">
          <IconCheck size={22} className="text-green-500" />
        </div>
        <div className="text-center">
          <h3 className="font-semibold text-foreground mb-1">Dashboard repariert</h3>
          <p className="text-sm text-muted-foreground max-w-xs">
            Das Problem wurde behoben. Bitte laden Sie die Seite neu.
          </p>
        </div>
        <Button size="sm" onClick={() => window.location.reload()}>
          <IconRefresh size={14} className="mr-1" />
          Neu laden
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center py-24 gap-4">
      <div className="w-12 h-12 rounded-2xl bg-destructive/10 flex items-center justify-center">
        <IconAlertCircle size={22} className="text-destructive" />
      </div>
      <div className="text-center">
        <h3 className="font-semibold text-foreground mb-1">Fehler beim Laden</h3>
        <p className="text-sm text-muted-foreground max-w-xs">
          {repairing ? repairStatus : error.message}
        </p>
      </div>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={onRetry} disabled={repairing}>
          Erneut versuchen
        </Button>
        <Button size="sm" onClick={handleRepair} disabled={repairing}>
          {repairing ? (
            <span className="inline-block w-3.5 h-3.5 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin mr-1" />
          ) : (
            <IconTool size={14} className="mr-1" />
          )}
          {repairing ? 'Reparatur läuft...' : 'Dashboard reparieren'}
        </Button>
      </div>
      {repairFailed && (
        <p className="text-sm text-destructive">
          Automatische Reparatur fehlgeschlagen. Bitte kontaktieren Sie den Support.
        </p>
      )}
    </div>
  );
}
