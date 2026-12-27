import './MemoryScreen.css';

import { ActionIcon, Button, Collapse, Group, Modal, Skeleton, Text, Title } from '@mantine/core';
import {
  IconArchive,
  IconArrowLeft,
  IconCheck,
  IconDownload,
  IconTrash,
  IconUpload,
} from '@tabler/icons-react';
import { type ChangeEvent, Fragment, useRef, useState } from 'react';

import SettingsRow from '@/components/SettingsMenu/SettingsRow';
import { useBackScreen } from '@/hooks/useBackScreen';
import type { BackupController } from '@/hooks/useBackup';
import { useMemoryUsage } from '@/hooks/useMemoryUsage';
import { BACKUP_ACCEPT } from '@/pkg/backup';
import { formatStorageSize, type MemoryCategory, type MemoryCategoryId } from '@/pkg/memory';
import { getMotionDurationMs, MOTION_EASING } from '@/pkg/motion';
import { ARCHIVE_RETENTION_OPTIONS } from '@/pkg/records';
import type { ArchiveRetention } from '@/pkg/types';

import ClearConfirmModal from './ClearConfirmModal';
import MemoryBreakdown, { type BreakdownCategoryId } from './MemoryBreakdown';
import MemoryCategoryRow from './MemoryCategoryRow';
import MemoryRing from './MemoryRing';

// Разбивка по дисциплинам есть только у личных данных; пустую категорию
// открывать незачем — диаграмма получилась бы пустой.
function breakdownTarget(category: MemoryCategory): BreakdownCategoryId | null {
  if (category.size <= 0) return null;
  return category.id === 'homework' || category.id === 'archive' ? category.id : null;
}

const CATEGORY_CONSEQUENCES: Record<string, string> = {
  schedulePrefs: 'Физра, «не ходить» и добор пропадут. Из расписания эти пометки не восстановятся.',
  homework: 'Все задания, заметки и вложения будут удалены. Восстановить их не получится.',
  archive: 'Выполненные задания и их вложения будут удалены. Восстановить их не получится.',
};

type ClearRequest =
  | { kind: 'all' }
  | { kind: 'category'; category: MemoryCategory }
  | { kind: 'discipline'; discipline: string; category: BreakdownCategoryId };

type MemorySelection = {
  id: MemoryCategoryId;
  moveToTop: boolean;
};

function clearMessage(request: ClearRequest): string {
  if (request.kind === 'all') {
    return 'Кэш, пометки пар, задания и архив будут удалены. Вернуть личные данные не получится.';
  }
  if (request.kind === 'discipline') {
    return request.category === 'homework'
      ? `Задания и заметки дисциплины «${request.discipline}» и их вложения будут удалены. Восстановить их не получится.`
      : `Выполненные задания дисциплины «${request.discipline}» и их вложения будут удалены. Восстановить их не получится.`;
  }
  return CATEGORY_CONSEQUENCES[request.category.id] ?? '';
}

type MemoryScreenProps = {
  opened: boolean;
  onClose: () => void;
  backup: BackupController;
  onResetRecords: () => void;
  onReloadRecords: () => void | Promise<void>;
  archiveRetention: ArchiveRetention;
  onChangeArchiveRetention: (value: ArchiveRetention) => void;
};

export default function MemoryScreen({
  opened,
  onClose,
  backup,
  onResetRecords,
  onReloadRecords,
  archiveRetention,
  onChangeArchiveRetention,
}: MemoryScreenProps) {
  const {
    categories,
    total,
    quota,
    loading,
    clearingId,
    clearingDiscipline,
    clearingAll,
    clearCategory,
    clearDiscipline,
    clearAll,
  } = useMemoryUsage(opened, onResetRecords, onReloadRecords);
  const [clearRequest, openConfirm, closeConfirm] = useBackScreen<ClearRequest>();
  const [selection, setSelection] = useState<MemorySelection | null>(null);
  const selectedCategory = selection?.id ?? null;
  const [expandedCategory, setExpandedCategory] = useState<BreakdownCategoryId | null>(null);
  const [breakdownVersion, setBreakdownVersion] = useState(0);
  const [retentionOpen, setRetentionOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const busy = backup.busy || clearingId !== null || clearingDiscipline !== null || clearingAll;

  const selectCategory = (id: MemoryCategoryId, moveToTop: boolean) => {
    setSelection((current) => (current?.id === id ? null : { id, moveToTop }));
    // Разворот может остаться только у выбранной категории; чужой закрываем.
    setExpandedCategory((current) => (current === id ? current : null));
  };

  const requestClear = (category: MemoryCategory) => {
    if (category.safe) {
      // После очистки разбивка устарела бы, поэтому разворот этой категории закрываем.
      if (expandedCategory === category.id) setExpandedCategory(null);
      void clearCategory(category.id);
      return;
    }
    openConfirm({ kind: 'category', category });
  };

  const requestDisciplineClear = (discipline: string) => {
    if (!expandedCategory) return;
    openConfirm({ kind: 'discipline', discipline, category: expandedCategory });
  };

  const confirmClear = () => {
    const request = clearRequest;
    if (!request) return;
    closeConfirm();
    if (request.kind === 'all') {
      setExpandedCategory(null);
      void clearAll();
      return;
    }
    if (request.kind === 'category') {
      if (expandedCategory === request.category.id) setExpandedCategory(null);
      void clearCategory(request.category.id);
      return;
    }
    // Список дисциплин после удаления перечитываем: строка исчезнет из разворота.
    void clearDiscipline(request.discipline, request.category).then(() =>
      setBreakdownVersion((value) => value + 1),
    );
  };

  const pickFile = () => {
    if (busy) return;
    fileInputRef.current?.click();
  };

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    // Значение сбрасываем, иначе повторный выбор того же файла не вызовет change.
    event.currentTarget.value = '';
    if (file) void backup.openFile(file);
  };

  const freeSpace = quota ? Math.max(0, quota.quota - quota.usage) : null;
  const retentionLabel =
    ARCHIVE_RETENTION_OPTIONS.find((option) => option.value === archiveRetention)?.label ?? '';
  // По умолчанию список идёт от самого тяжёлого к лёгкому. Выбранная на кольце
  // категория поднимается первой, чтобы сразу было видно подсветку, а выбор
  // строки списка оставляет порядок прежним.
  const sortedCategories = [...categories].sort((a, b) => b.size - a.size);
  const orderedCategories = selection?.moveToTop
    ? [
        ...sortedCategories.filter((category) => category.id === selection.id),
        ...sortedCategories.filter((category) => category.id !== selection.id),
      ]
    : sortedCategories;

  return (
    <>
      <Modal
        opened={opened}
        onClose={onClose}
        fullScreen
        withCloseButton={false}
        transitionProps={{ duration: 0 }}
        title={
          <Group gap="xs" wrap="nowrap" w="100%">
            <ActionIcon
              variant="subtle"
              color="gray"
              size={36}
              onClick={onClose}
              aria-label="Назад"
            >
              <IconArrowLeft size={24} />
            </ActionIcon>
            <Title order={3}>Данные и память</Title>
          </Group>
        }
        classNames={{
          content: 'memoryScreenContent',
          header: 'memoryScreenHeader',
          body: 'memoryScreenBody',
        }}
      >
        <div className="memoryLayout">
          <div className="memoryScroll">
            <section className="memorySummary">
              {loading ? (
                <Skeleton height={184} width={184} circle />
              ) : (
                <MemoryRing
                  categories={categories}
                  total={total}
                  selectedId={selectedCategory}
                  onSelect={(id) => selectCategory(id, true)}
                />
              )}
              {!loading && (
                <Text size="sm" c="dimmed" ta="center">
                  {freeSpace !== null
                    ? `Свободно ${formatStorageSize(freeSpace)}`
                    : 'Браузер не сообщает размер хранилища'}
                </Text>
              )}
              {!loading && total === 0 && (
                <Text size="sm" c="dimmed" ta="center">
                  Пока ничего не сохранено
                </Text>
              )}
            </section>

            <section>
              <div className="settingsSectionTitle">Память приложения</div>
              <div className="settingsCard">
                {loading
                  ? [0, 1, 2, 3].map((index) => (
                      <div key={index} className="memorySkeletonRow">
                        <Skeleton height={36} circle />
                        <Skeleton height={16} />
                      </div>
                    ))
                  : orderedCategories.map((category) => {
                      const target = breakdownTarget(category);
                      const expanded = target !== null && expandedCategory === target;
                      return (
                        <Fragment key={category.id}>
                          <MemoryCategoryRow
                            category={category}
                            clearing={clearingId === category.id}
                            disabled={busy}
                            expanded={expanded}
                            highlighted={category.id === selectedCategory}
                            onSelect={() => selectCategory(category.id, false)}
                            onClear={() => requestClear(category)}
                            onOpen={
                              target
                                ? () =>
                                    setExpandedCategory((current) =>
                                      current === target ? null : target,
                                    )
                                : undefined
                            }
                          />
                          {target && (
                            <Collapse
                              className="memoryBreakdownCollapse"
                              expanded={expanded}
                              transitionDuration={getMotionDurationMs()}
                              transitionTimingFunction={MOTION_EASING}
                            >
                              <MemoryBreakdown
                                category={target}
                                deleting={clearingDiscipline}
                                refreshToken={breakdownVersion}
                                onDelete={requestDisciplineClear}
                                onClearAll={() => requestClear(category)}
                              />
                            </Collapse>
                          )}
                        </Fragment>
                      );
                    })}
              </div>
              <Button
                variant="default"
                fullWidth
                mt="sm"
                mb="2xl"
                radius="lg"
                leftSection={<IconTrash size={20} />}
                disabled={busy || loading || total === 0}
                onClick={() => openConfirm({ kind: 'all' })}
              >
                Очистить все
              </Button>
            </section>

            <section>
              <div className="settingsSectionTitle">Архив заданий</div>
              <div className="settingsCard">
                <SettingsRow
                  icon={<IconArchive size={20} />}
                  title="Очищать архив через"
                  description="Выполненные задания старше срока удаляются сами"
                  right={
                    <Text size="sm" c="dimmed">
                      {retentionLabel}
                    </Text>
                  }
                  chevron
                  onClick={() => setRetentionOpen((value) => !value)}
                />
                {retentionOpen &&
                  ARCHIVE_RETENTION_OPTIONS.map((option) => (
                    <SettingsRow
                      key={option.value}
                      nested
                      title={option.label}
                      right={
                        archiveRetention === option.value ? (
                          <IconCheck size={20} className="settingsCheck" />
                        ) : null
                      }
                      onClick={() => {
                        onChangeArchiveRetention(option.value);
                        setRetentionOpen(false);
                      }}
                    />
                  ))}
              </div>
            </section>

            <section>
              <div className="settingsSectionTitle">Резервная копия</div>
              <div className="settingsCard">
                <SettingsRow
                  icon={<IconDownload size={20} />}
                  title="Экспортировать всё"
                  description="Настройки и задания с вложениями"
                  disabled={busy || loading}
                  onClick={() => void backup.exportAll()}
                />
                <SettingsRow
                  icon={<IconDownload size={20} />}
                  title="Экспортировать задания"
                  description="Только задания и вложения"
                  disabled={busy || loading}
                  onClick={() => void backup.exportHomework()}
                />
                <SettingsRow
                  icon={<IconUpload size={20} />}
                  title="Импортировать из файла"
                  description="Заменить или объединить данные"
                  disabled={busy || loading}
                  onClick={pickFile}
                />
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept={BACKUP_ACCEPT}
                hidden
                onChange={handleFile}
              />
            </section>
          </div>
        </div>
      </Modal>

      <ClearConfirmModal
        message={clearRequest ? clearMessage(clearRequest) : null}
        busy={clearingId !== null || clearingDiscipline !== null || clearingAll}
        backupBusy={backup.busy}
        onBackup={() => void backup.exportAll()}
        onConfirm={confirmClear}
        onCancel={closeConfirm}
      />
    </>
  );
}
