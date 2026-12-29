/**
 * Views — the sub-navigation inside a dashboard tab. A view is rendered the
 * first time it is opened and then stays mounted (hidden), so filters, pages
 * and half-typed forms survive switching between views.
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useAdmin } from '../state/useAdmin';
import type { TabId } from '../types';
import SubTabs, { type SubTabItem } from './SubTabs';

export interface ViewDef<T extends string> extends SubTabItem<T> { render: (active: boolean) => ComponentChildren; }

export default function Views<T extends string>({ tab, tabActive, views, label }: { tab: TabId; tabActive: boolean; views: ViewDef<T>[]; label: string }) {
  const { requestedView } = useAdmin();
  const ids = views.map((view) => view.id) as string[];
  const requested = requestedView && requestedView.tab === tab && ids.includes(requestedView.view) ? (requestedView.view as T) : null;
  const [active, setActive] = useState<T>(requested ?? views[0].id);
  const [seen, setSeen] = useState<T[]>([requested ?? views[0].id]);
  const open = (id: T) => {
    setActive(id);
    setSeen((list) => (list.includes(id) ? list : [...list, id]));
    const url = new URL(window.location.href);
    if (url.searchParams.get('tab') === tab || tab === 'overview') { url.searchParams.set('view', id); window.history.replaceState(null, '', url); }
  };
  useEffect(() => { if (requested) open(requested); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [requestedView?.nonce, requested]);
  return (
    <>
      <SubTabs items={views.map(({ render: _render, ...item }) => item)} active={active} onChange={open} label={label} className="sub-tabs--wide" />
      {views.filter((view) => seen.includes(view.id)).map((view) => (
        <div key={view.id} hidden={view.id !== active} class="view">{view.render(tabActive && view.id === active)}</div>
      ))}
    </>
  );
}
