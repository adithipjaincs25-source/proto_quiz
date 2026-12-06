<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  applyClockOffset,
  computeTimeGapMinutes,
  decodeBase64,
  encodeBase64,
  sha256Hex,
} from '@/utils/tools';

const rawTime = ref('02:20');
const offsetMin = ref(-6);
const compareTime = ref('01:54');

const correctedTime = computed(() => applyClockOffset(rawTime.value, offsetMin.value) ?? 'Invalid');
const gapMinutes = computed(() => computeTimeGapMinutes(compareTime.value, correctedTime.value));

const b64Input = ref('TlJH');
const b64Output = ref('');
const b64Error = ref('');

function runDecode() {
  b64Error.value = '';
  try {
    b64Output.value = decodeBase64(b64Input.value);
  } catch {
    b64Error.value = 'Invalid Base64 input';
  }
}

function runEncode() {
  b64Error.value = '';
  b64Output.value = encodeBase64(b64Input.value);
}

const hashInput = ref('');
const hashCompare = ref('');
const hashDigest = ref('');

async function computeHash() {
  hashDigest.value = await sha256Hex(hashInput.value);
}

const hashesMatch = computed(
  () =>
    hashDigest.value.length > 0 &&
    hashCompare.value.trim().toLowerCase() === hashDigest.value.toLowerCase(),
);
</script>

<template>
  <aside class="card tools-panel" aria-label="Investigator tools">
    <h3>Investigator Tools</h3>

    <div class="tool-block">
      <h4>Clock &amp; Time-Difference</h4>
      <div class="tool-row">
        <label>
          <span>Raw (HH:MM)</span>
          <input v-model="rawTime" class="input" type="text" />
        </label>
        <label>
          <span>Offset (min)</span>
          <input v-model.number="offsetMin" class="input" type="number" />
        </label>
      </div>
      <div class="preset-row">
        <button type="button" class="btn" @click="offsetMin = -6">Server (-6)</button>
        <button type="button" class="btn" @click="offsetMin = 2">Badge (+2)</button>
        <button type="button" class="btn" @click="offsetMin = 1">CCTV (+1)</button>
      </div>
      <p class="mono-out">Corrected: {{ correctedTime }}</p>
      <label>
        <span>Compare With (HH:MM)</span>
        <input v-model="compareTime" class="input" type="text" />
      </label>
      <p class="mono-out">Gap: {{ gapMinutes !== null ? `${gapMinutes} min` : 'Invalid' }}</p>
    </div>

    <div class="tool-block">
      <h4>Base64 Tool</h4>
      <input v-model="b64Input" class="input" type="text" aria-label="Base64 input" />
      <div class="preset-row">
        <button type="button" class="btn" @click="runDecode">Decode</button>
        <button type="button" class="btn" @click="runEncode">Encode</button>
      </div>
      <p v-if="b64Error" class="err-text">{{ b64Error }}</p>
      <p v-else class="mono-out">{{ b64Output }}</p>
    </div>

    <div class="tool-block">
      <h4>SHA-256 Hash Compare</h4>
      <input
        v-model="hashInput"
        class="input"
        type="text"
        placeholder="Text to hash"
        aria-label="Text to SHA-256 hash"
      />
      <button type="button" class="btn" @click="computeHash">Compute SHA-256</button>
      <p v-if="hashDigest" class="mono-out">{{ hashDigest }}</p>
      <input
        v-model="hashCompare"
        class="input"
        type="text"
        placeholder="Expected hash to compare"
        aria-label="Expected hash"
      />
      <p v-if="hashCompare" class="mono-out">
        Match: {{ hashesMatch ? 'YES' : 'NO' }}
      </p>
    </div>

    <div class="tool-block">
      <h4>Rules &amp; Evidence-Strength Reference</h4>
      <ul class="rules-list">
        <li><span class="badge badge-verified">VERIFIED</span> May conclude facts directly</li>
        <li><span class="badge badge-partial">PARTIAL</span> Must corroborate with another source</li>
        <li><span class="badge badge-failed">FAILED</span> Must NOT conclude; reject artifact</li>
      </ul>
    </div>
  </aside>
</template>

<style scoped>
.tools-panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.tools-panel h3,
.tools-panel h4 {
  margin: 0 0 var(--space-2);
}

.tool-block {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding-top: var(--space-3);
  border-top: 1px solid var(--border-subtle);
}

.tool-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-2);
}

.preset-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.mono-out {
  margin: 0;
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  color: var(--text-secondary);
  word-break: break-all;
}

.rules-list {
  margin: 0;
  padding-left: var(--space-4);
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  font-size: var(--text-xs);
}

.err-text {
  color: var(--status-failed);
  font-size: var(--text-xs);
}
</style>
