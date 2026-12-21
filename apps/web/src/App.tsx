import { t } from './i18n';
import { useQuery } from '@tanstack/react-query';
import { Link, Route, Routes, useNavigate, useParams } from 'react-router';
import { ChevronDown, ChevronRight, AudioLines, CalendarDays, FlaskConical } from 'lucide-react';
import { Toaster } from 'sonner';
import { Session, cancellable, useTRPC } from './api';
import { useViewer } from './viewer';
import { LoadError, Skeleton } from './components/ui';
import { Meeting } from './Meeting';
import { DirectoryContext, MyActions } from './Collaboration';
import { SearchPage } from './Search';
import { Search, ListChecks } from 'lucide-react';
import { dateLabel } from './dates';

function Directory() {
  const api = useTRPC();
  const users = useQuery(api.demo.listUsers.queryOptions(undefined, cancellable));
  const { id, switchTo } = useViewer();
  const navigate = useNavigate();
  const viewer = users.data?.find((user) => user.id === id) ?? users.data?.[0];
  return (
    <>
      <header className="topbar">
        <Link to="/" className="brand">
          <span>
            <AudioLines size={23} strokeWidth={2.6} />
          </span>
          {t.common.brand}
        </Link>
        <div className="flex items-center gap-5">
          <span className="hidden items-center gap-2 text-xs font-medium text-muted sm:flex">
            <FlaskConical size={15} />
            {t.common.demo}
          </span>
          {viewer && (
            <label className="viewer">
              <span className="avatar">
                {viewer.name
                  .split(' ')
                  .map((word) => word[0])
                  .slice(0, 2)
                  .join('')}
              </span>
              <span className="truncate">{viewer.name}</span>
              <ChevronDown size={16} />
              <select
                aria-label={t.common.viewer}
                value={viewer.id}
                onChange={(event) => {
                  switchTo(event.target.value);
                  void navigate('/', { replace: true });
                }}
              >
                {users.data?.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </header>
      {users.isError ? (
        <main className="m-auto max-w-lg p-6">
          <LoadError label={t.common.usersError} retry={users.refetch} />
        </main>
      ) : !viewer ? (
        <main className="p-8">{users.isPending ? <Skeleton /> : t.common.noUsers}</main>
      ) : (
        <DirectoryContext.Provider value={users.data ?? []}>
          <Session key={viewer.id} userId={viewer.id}>
            <Routes>
              <Route path="/search" element={<SearchPage />} />
              <Route path="/actions" element={<MyActions />} />
              <Route path="/" element={<Workspace />} />
              <Route path="/reunions/:meetingId" element={<Workspace />} />
              <Route
                path="*"
                element={
                  <Link className="block p-8" to="/">
                    {t.meetings.back}
                  </Link>
                }
              />
            </Routes>
          </Session>
        </DirectoryContext.Provider>
      )}
    </>
  );
}

function Workspace() {
  const { meetingId } = useParams();
  const api = useTRPC();
  const list = useQuery(api.meetings.list.queryOptions(undefined, cancellable));
  if (list.isError)
    return (
      <main className="mx-auto max-w-lg p-6">
        <LoadError label={t.meetings.listError} retry={list.refetch} />
      </main>
    );
  const active = meetingId ?? list.data?.[0]?.id;
  const current = list.data?.find((row) => row.id === active);
  return (
    <div className={'workspace ' + (meetingId ? 'has-selection' : '')}>
      <aside>
        <Link className="compact mb-2 w-full justify-center" to="/search">
          <Search />
          {t.search.heading}
        </Link>
        <Link className="compact mb-6 w-full justify-center" to="/actions">
          <ListChecks />
          {t.team.mine}
        </Link>
        <div className="mb-5 flex items-center gap-3 px-2">
          <h1 className="text-xl font-semibold tracking-tight">{t.meetings.heading}</h1>
          {list.data && (
            <span className="rounded-full bg-slate-200/70 px-2 py-0.5 text-xs font-semibold">
              {list.data.length}
            </span>
          )}
        </div>
        {list.isPending ? (
          <Skeleton />
        ) : !list.data.length ? (
          <p className="p-2 text-sm text-muted">{t.meetings.empty}</p>
        ) : (
          <nav aria-label={t.meetings.heading}>
            {list.data.map((row) => (
              <Link
                key={row.id}
                to={'/reunions/' + row.id}
                aria-current={row.id === active ? 'page' : undefined}
                className="meeting-link"
              >
                <span className="date-tile">
                  <b>{dateLabel(row.startedAt, { day: '2-digit' })}</b>
                  {dateLabel(row.startedAt, { month: 'short' }).replace('.', '')}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 font-semibold">{row.title}</span>
                  <span className="mt-1 block text-xs text-muted">
                    {dateLabel(row.startedAt, {
                      weekday: 'long',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0" />
              </Link>
            ))}
          </nav>
        )}
      </aside>
      <main key={active} className="detail">
        <div className="mx-auto max-w-4xl">
          <Link
            className="mb-6 inline-flex items-center gap-2 text-sm font-medium text-primary md:hidden"
            to="/"
          >
            <CalendarDays size={16} />
            {t.meetings.heading}
          </Link>
          {list.isPending ? (
            <Skeleton />
          ) : current ? (
            <Meeting key={current.id} meetingId={current.id} />
          ) : (
            <div className="py-16 text-center">
              <h2 className="text-xl font-semibold">
                {meetingId ? t.meetings.unavailable : t.meetings.none}
              </h2>
              <Link to="/" className="mt-4 inline-block text-primary">
                {t.meetings.backToList}
              </Link>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

export function App() {
  return (
    <Session>
      <Directory />
      <Toaster containerAriaLabel={t.common.notifications} position="bottom-right" />
    </Session>
  );
}
