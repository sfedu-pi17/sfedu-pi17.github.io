import { ActionIcon } from '@mantine/core';
import {
  IconApps,
  IconArchive,
  IconCalendarStats,
  IconChevronDown,
  IconNotes,
  type IconProps,
  IconStar,
  IconTrash,
} from '@tabler/icons-react';
import type { ComponentType } from 'react';

import { formatStorageSize, type MemoryCategory, type MemoryCategoryId } from '@/pkg/memory';

type MemoryCategoryRowProps = {
  category: MemoryCategory;
  clearing: boolean;
  disabled: boolean;
  expanded?: boolean;
  highlighted?: boolean;
  onSelect: () => void;
  onClear: () => void;
  onOpen?: () => void;
};

const ICONS: Record<MemoryCategoryId, ComponentType<IconProps>> = {
  scheduleCache: IconCalendarStats,
  appShell: IconApps,
  schedulePrefs: IconStar,
  homework: IconNotes,
  archive: IconArchive,
};

export default function MemoryCategoryRow({
  category,
  clearing,
  disabled,
  expanded,
  highlighted,
  onSelect,
  onClear,
  onOpen,
}: MemoryCategoryRowProps) {
  const Icon = ICONS[category.id];
  const content = (
    <>
      <span
        className={
          highlighted ? 'memoryCategoryDot memoryCategoryDotHighlighted' : 'memoryCategoryDot'
        }
        style={{ backgroundColor: category.color }}
        aria-hidden
      />
      <Icon size={20} className="memoryCategoryIcon" />
      <span className="memoryCategoryText">
        <span className="memoryCategoryTitle">{category.label}</span>
        <span className="memoryCategoryDescription">{category.description}</span>
      </span>
      <span className="memoryCategorySize">
        <span>{formatStorageSize(category.size)}</span>
        {category.size > 0 && (
          <span className="memoryCategoryPercent">{category.percentLabel}</span>
        )}
      </span>
      {onOpen && (
        // Коробка шириной с иконку-корзину: иначе раскрываемые строки уже остальных.
        <span className="memoryCategoryChevronBox">
          <IconChevronDown
            size={16}
            className={
              expanded ? 'memoryCategoryChevron memoryCategoryChevronOpen' : 'memoryCategoryChevron'
            }
          />
        </span>
      )}
    </>
  );
  return (
    <div className="memoryCategoryRow">
      {onOpen ? (
        <button
          type="button"
          className="memoryCategoryOpen"
          aria-expanded={expanded}
          aria-pressed={highlighted}
          onClick={() => {
            onSelect();
            onOpen();
          }}
        >
          {content}
        </button>
      ) : (
        <>
          <button
            type="button"
            className="memoryCategoryOpen"
            aria-pressed={highlighted}
            onClick={onSelect}
          >
            {content}
          </button>
          {/* У раскрываемых категорий корзина переехала внутрь разворота
              первой строкой «Удалить все». */}
          <ActionIcon
            variant="subtle"
            color="gray"
            size={36}
            loading={clearing}
            disabled={disabled || category.size <= 0}
            onClick={onClear}
            aria-label={`Удалить: ${category.label}`}
          >
            <IconTrash size={20} />
          </ActionIcon>
        </>
      )}
    </div>
  );
}
