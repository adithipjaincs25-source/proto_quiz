<template>
  <main class="center-wrap">
    <section class="card center-card">
      <h1>404 — Page Not Found</h1>
      <p>The page you requested does not exist.</p>
      <router-link to="/lobby" class="btn btn-primary">Return to Lobby</router-link>
    </section>
  </main>
</template>

<style scoped>
.center-wrap {
  min-height: 70vh;
  display: grid;
  place-items: center;
  padding: var(--space-4);
}

.center-card {
  max-width: 440px;
  text-align: center;
}
</style>
