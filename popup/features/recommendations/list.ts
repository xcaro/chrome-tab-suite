import type { Recommendation } from '@application/recommend-tabs';
import type { RecommendationsView } from '@platform/contracts';
import { TabsService } from '@platform';
import { handleAsync } from '@popup/ui/async';
import { byId } from '@popup/ui/elements';
import { showToast } from '@popup/ui/toast';
import { groupRecommendations } from './state.ts';
import { buildExpandableGroup } from '@popup/ui/lists/expandable-group';
import { memoizeNode, renderKeyedList, type NodeState } from '@popup/ui/lists/keyed-list';
import { renderEmptyState } from '@popup/ui/empty-state';
import { buildRecommendationRow } from './row.ts';

async function jumpToTab(id: number) {
  try {
    await TabsService.focus(id);
  } catch {
    showToast('Could not jump to the tab', 'error');
  }
}

type RowState = NodeState & { checkbox?: HTMLInputElement };

export function initRecommendationList({
  isSelected,
  onSelect,
  onClose,
}: {
  isSelected: (id: number) => boolean;
  onSelect: (item: Recommendation, checked: boolean) => void;
  onClose: (item: Recommendation) => void;
}) {
  const list = byId('recommendationsList');
  const checkboxes = new Map<number, HTMLInputElement>();
  const expandedGroups = new Set<string>();

  function renderRow(item: Recommendation, rowState: RowState, expandedParents: ReadonlySet<number>) {
    const row = memoizeNode(rowState, [JSON.stringify(item)], () => {
      const built = buildRecommendationRow(item, isSelected(item.id), {
        onFocus: handleAsync(jumpToTab),
        childrenExpanded: expandedParents.has(item.id),
        onChange: (checked) => {
          onSelect(item, checked);
        },
        onClose: () => onClose(item),
      });
      rowState.checkbox = built.checkbox;
      return built.row;
    });
    if (!rowState.checkbox) throw new Error('Missing recommendation checkbox');
    rowState.checkbox.checked = isSelected(item.id);
    checkboxes.set(item.id, rowState.checkbox);
    return row;
  }
  function showCandidates(view: RecommendationsView, next: Recommendation[], emptyTitle: string) {
    const badge = byId('recommendationsBadge');
    badge.textContent = String(next.length);
    badge.style.display = next.length ? '' : 'none';
    checkboxes.clear();
    if (!next.length) {
      renderEmptyState(list, { title: emptyTitle });
    } else {
      const expandedParents = new Set(
        [...list.querySelectorAll<HTMLDetailsElement>('.recommendation-children[open]')].map((details) =>
          Number(details.dataset.parentId),
        ),
      );
      const groups = groupRecommendations(next, view);
      renderKeyedList(
        list,
        [...groups],
        ([title]) => view + ':' + title,
        ([title, items], record) => {
          const state: NodeState & { marker?: HTMLElement } = record;
          if (!state.marker) {
            state.marker = document.createElement('span');
            state.marker.className = 'recommendation-marker';
            state.marker.setAttribute('aria-hidden', 'true');
          }
          const group = buildExpandableGroup(
            {
              title,
              items,
              countLabel: String(items.length),
              headerIcon: state.marker,
              initiallyExpanded: expandedGroups.has(record.key),
              onExpandedChange: (expanded) => {
                if (expanded) expandedGroups.add(record.key);
                else expandedGroups.delete(record.key);
              },
              renderContent(container, items) {
                renderKeyedList(
                  container,
                  items,
                  (item) => item.id,
                  (item, rowState: RowState) => {
                    return renderRow(item, rowState, expandedParents);
                  },
                );
              },
            },
            state,
          );
          group.dataset.priority = String(items[0].priority);
          return group;
        },
      );
    }
  }

  return {
    showCandidates,
    uncheck(id: number) {
      const checkbox = checkboxes.get(id);
      if (checkbox) checkbox.checked = false;
    },
  };
}
