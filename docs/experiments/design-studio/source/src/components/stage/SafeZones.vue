<script setup>
defineProps({ kind: { type: String, required: true } })
const now = new Date()
const time = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M/i, '')
const day = now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })
</script>

<template>
  <div class="zones" :class="kind" aria-hidden="true">
    <template v-if="kind === 'phone'">
      <div class="clock"><b>{{ time }}</b><span>{{ day }}</span></div>
      <i class="zone notice one" /><i class="zone notice two" />
      <i class="zone button left" /><i class="zone button right" /><i class="home" />
    </template>
    <template v-else>
      <i class="menu-bar" />
      <i class="zone widget one" /><i class="zone widget two" /><i class="zone widget three" />
      <i class="icons"><b v-for="n in 4" :key="n" /></i>
      <i class="zone dock"><b v-for="n in 8" :key="n" /></i>
    </template>
  </div>
</template>

<style scoped>
.zones { position: absolute; z-index: 2; inset: 0; overflow: clip; border-radius: inherit; container-type: size; pointer-events: none; color: white; }
.zone { position: absolute; background: rgb(255 255 255 / 24%); box-shadow: inset 0 0 0 1px rgb(255 255 255 / 55%), 0 4px 18px rgb(0 0 0 / 14%); }
.phone .clock { position: absolute; inset: 9cqh 0 auto; display: grid; justify-items: center; text-shadow: 0 1px 12px rgb(0 0 0 / 38%); }
.phone .clock b { order: 2; font: 600 min(21cqw, 15cqh)/1.05 var(--ui); font-variant-numeric: tabular-nums; letter-spacing: -0.03em; }
.phone .clock span { font: 600 min(4.6cqw, 3.4cqh)/1.3 var(--ui); }
.phone .notice { inset-inline: 5cqw; block-size: 8cqh; border-radius: 2.4cqh; }
.phone .one { inset-block-end: 25cqh; }
.phone .two { inset-block-end: 15.8cqh; }
.phone .button { inset-block-end: 5cqh; inline-size: 7cqh; block-size: 7cqh; border-radius: 50%; }
.phone .left { inset-inline-start: 9cqw; }
.phone .right { inset-inline-end: 9cqw; }
.phone .home { position: absolute; inset: auto 34cqw 1.6cqh; block-size: 0.6cqh; border-radius: 1cqh; background: white; }
.desktop .menu-bar { position: absolute; inset: 0 0 auto; block-size: 3.2cqh; background: rgb(255 255 255 / 34%); }
.desktop .widget { inset-inline-start: 2cqw; border-radius: 2.4cqh; }
.desktop .one { inset-block-start: 6cqh; inline-size: 20cqh; block-size: 20cqh; }
.desktop .two { inset-block-start: 6cqh; inset-inline-start: calc(2cqw + 22cqh); inline-size: 20cqh; block-size: 20cqh; }
.desktop .three { inset-block-start: 28cqh; inline-size: 42cqh; block-size: 20cqh; }
.desktop .icons { position: absolute; inset: 7cqh 2.4cqw auto auto; display: grid; gap: 4cqh; }
.desktop .icons b { inline-size: 7cqh; block-size: 7cqh; border-radius: 1.6cqh; background: rgb(255 255 255 / 40%); }
.desktop .dock { inset: auto 0 1.6cqh; display: flex; gap: 1cqh; inline-size: fit-content; margin-inline: auto; padding: 1cqh; border-radius: 2.4cqh; }
.desktop .dock b { inline-size: 6cqh; block-size: 6cqh; border-radius: 1.4cqh; background: rgb(255 255 255 / 46%); }
</style>
