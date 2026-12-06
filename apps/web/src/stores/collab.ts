import { defineStore } from 'pinia';
import { ref } from 'vue';
import { apiClient, ApiClientError } from '@/api/client';
import type { ApiPaths } from '@/api/generated';

export type BoardItem = ApiPaths['/team/board']['GET']['response']['items'][number];
export type ChatMessage = ApiPaths['/team/chat']['GET']['response']['messages'][number];
export type FindingItem = ApiPaths['/team/findings']['GET']['response']['findings'][number];
export type TimelineEntry = ApiPaths['/team/timeline']['GET']['response']['entries'][number];
export type SuspectEntry = ApiPaths['/team/suspects']['GET']['response']['entries'][number];

export const useCollabStore = defineStore('collab', () => {
  const notesContent = ref('');
  const notesVersion = ref(0);
  const notesSaveState = ref<'idle' | 'saving' | 'saved' | 'conflict' | 'error'>('idle');
  const notesConflict = ref<{ currentContent: string; currentVersion: number } | null>(null);
  const boardItems = ref<BoardItem[]>([]);
  const chatMessages = ref<ChatMessage[]>([]);
  const findings = ref<FindingItem[]>([]);
  const unreadFindings = ref(0);
  const timeline = ref<TimelineEntry[]>([]);
  const timelineVersion = ref(0);
  const suspects = ref<SuspectEntry[]>([]);
  const suspectsVersion = ref(0);
  const loading = ref(false);
  const error = ref<string | null>(null);

  async function fetchNotes(): Promise<void> {
    const res = await apiClient.request('/team/notes', 'GET');
    notesContent.value = res.content;
    notesVersion.value = res.version;
    notesConflict.value = null;
  }

  async function saveNotes(content: string): Promise<boolean> {
    error.value = null;
    notesSaveState.value = 'saving';
    try {
      const res = await apiClient.request('/team/notes', 'PUT', {
        body: { content, version: notesVersion.value },
      });
      notesContent.value = res.content;
      notesVersion.value = res.version;
      notesConflict.value = null;
      notesSaveState.value = 'saved';
      return true;
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409 && err.details) {
        notesConflict.value = err.details as { currentContent: string; currentVersion: number };
        notesSaveState.value = 'conflict';
      } else {
        error.value = err instanceof Error ? err.message : 'Failed to save notes';
        notesSaveState.value = 'error';
      }
      return false;
    }
  }

  async function fetchChat(): Promise<void> {
    const res = await apiClient.request('/team/chat', 'GET');
    chatMessages.value = [...res.messages].reverse();
  }

  async function sendChat(body: string): Promise<boolean> {
    error.value = null;
    try {
      const res = await apiClient.request('/team/chat', 'POST', { body: { body } });
      chatMessages.value.push(res.message);
      return true;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to send message';
      return false;
    }
  }

  async function fetchFindings(): Promise<void> {
    const res = await apiClient.request('/team/findings', 'GET');
    findings.value = res.findings;
  }

  async function sendFinding(stageId: string, body: string): Promise<boolean> {
    error.value = null;
    try {
      const res = await apiClient.request('/team/findings', 'POST', {
        body: { stageId, body },
      });
      findings.value.unshift(res.finding);
      return true;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to send finding';
      return false;
    }
  }

  async function fetchBoard(): Promise<void> {
    const res = await apiClient.request('/team/board', 'GET');
    boardItems.value = res.items;
  }

  async function addBoardItem(input: {
    kind: string;
    label: string;
    x: number;
    y: number;
    tag: 'none' | 'verified' | 'partial' | 'failed';
  }): Promise<void> {
    const res = await apiClient.request('/team/board', 'POST', { body: input });
    boardItems.value.push(res.item);
  }

  async function moveOrTagBoardItem(
    id: string,
    patch: { x?: number; y?: number; tag?: 'none' | 'verified' | 'partial' | 'failed'; version: number },
  ): Promise<void> {
    const res = await apiClient.rawRequest<{ item: BoardItem }>(`/team/board/${id}`, 'PATCH', {
      body: patch,
    });
    const idx = boardItems.value.findIndex((i) => i.id === id);
    if (idx !== -1) boardItems.value[idx] = res.item;
  }

  async function removeBoardItem(id: string): Promise<void> {
    await apiClient.rawRequest(`/team/board/${id}`, 'DELETE');
    boardItems.value = boardItems.value.filter((i) => i.id !== id);
  }

  async function fetchTimeline(): Promise<void> {
    const res = await apiClient.request('/team/timeline', 'GET');
    timeline.value = res.entries;
    timelineVersion.value = res.version;
  }

  async function saveTimeline(entries: TimelineEntry[]): Promise<void> {
    const res = await apiClient.request('/team/timeline', 'PUT', {
      body: { entries, version: timelineVersion.value },
    });
    timeline.value = res.entries;
    timelineVersion.value = res.version;
  }

  async function fetchSuspects(): Promise<void> {
    const res = await apiClient.request('/team/suspects', 'GET');
    suspects.value = res.entries;
    suspectsVersion.value = res.version;
  }

  async function saveSuspects(entries: SuspectEntry[]): Promise<void> {
    const res = await apiClient.request('/team/suspects', 'PUT', {
      body: { entries, version: suspectsVersion.value },
    });
    suspects.value = res.entries;
    suspectsVersion.value = res.version;
  }

  async function fetchAll(): Promise<void> {
    loading.value = true;
    try {
      await Promise.all([
        fetchNotes(),
        fetchChat(),
        fetchFindings(),
        fetchBoard(),
        fetchTimeline(),
        fetchSuspects(),
      ]);
    } finally {
      loading.value = false;
    }
  }

  return {
    notesContent,
    notesVersion,
    notesSaveState,
    notesConflict,
    boardItems,
    chatMessages,
    findings,
    unreadFindings,
    timeline,
    timelineVersion,
    suspects,
    suspectsVersion,
    loading,
    error,
    fetchNotes,
    saveNotes,
    fetchChat,
    sendChat,
    fetchFindings,
    sendFinding,
    fetchBoard,
    addBoardItem,
    moveOrTagBoardItem,
    removeBoardItem,
    fetchTimeline,
    saveTimeline,
    fetchSuspects,
    saveSuspects,
    fetchAll,
  };
});
