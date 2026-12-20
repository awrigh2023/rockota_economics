// vite.config.ts
import { defineConfig } from "file:///sessions/brave-intelligent-pasteur/mnt/rockota/rockota/rockota_economics/rockota_economics/node_modules/vite/dist/node/index.js";
import react from "file:///sessions/brave-intelligent-pasteur/mnt/rockota/rockota/rockota_economics/rockota_economics/node_modules/@vitejs/plugin-react/dist/index.js";
import { VitePWA } from "file:///sessions/brave-intelligent-pasteur/mnt/rockota/rockota/rockota_economics/rockota_economics/node_modules/vite-plugin-pwa/dist/index.js";
var vite_config_default = defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      // Precache only the app shell + icons (NOT the large PDFs/images in public/).
      includeAssets: [
        "apple-touch-icon.png",
        "rockwell_icon_192.png",
        "rockwell_icon_512.png",
        "rockwell_icon_maskable_512.png",
        "rockwell_icon.svg"
      ],
      manifest: {
        name: "Rockota",
        short_name: "Rockota",
        description: "Rockota \u2014 tasks, schedule, and calendar",
        theme_color: "#008080",
        background_color: "#ffffff",
        display: "standalone",
        orientation: "portrait",
        start_url: "/m",
        scope: "/",
        icons: [
          { src: "/rockwell_icon_192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "/rockwell_icon_512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: "/rockwell_icon_maskable_512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }
        ]
      },
      workbox: {
        // Shell only — keeps the precache small and fast.
        globPatterns: ["**/*.{js,css,html}"],
        navigateFallback: "/index.html",
        // Live data from the backend: network-first so tasks/schedule/calendar are fresh,
        // with a short cache fallback if offline.
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.origin === "https://rockota-backend.onrender.com",
            handler: "NetworkFirst",
            options: {
              cacheName: "rockota-api",
              networkTimeoutSeconds: 10,
              expiration: { maxEntries: 120, maxAgeSeconds: 60 * 60 * 24 },
              cacheableResponse: { statuses: [0, 200] }
            }
          }
        ]
      }
    })
  ]
});
export {
  vite_config_default as default
};
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsidml0ZS5jb25maWcudHMiXSwKICAic291cmNlc0NvbnRlbnQiOiBbImNvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9kaXJuYW1lID0gXCIvc2Vzc2lvbnMvYnJhdmUtaW50ZWxsaWdlbnQtcGFzdGV1ci9tbnQvcm9ja290YS9yb2Nrb3RhL3JvY2tvdGFfZWNvbm9taWNzL3JvY2tvdGFfZWNvbm9taWNzXCI7Y29uc3QgX192aXRlX2luamVjdGVkX29yaWdpbmFsX2ZpbGVuYW1lID0gXCIvc2Vzc2lvbnMvYnJhdmUtaW50ZWxsaWdlbnQtcGFzdGV1ci9tbnQvcm9ja290YS9yb2Nrb3RhL3JvY2tvdGFfZWNvbm9taWNzL3JvY2tvdGFfZWNvbm9taWNzL3ZpdGUuY29uZmlnLnRzXCI7Y29uc3QgX192aXRlX2luamVjdGVkX29yaWdpbmFsX2ltcG9ydF9tZXRhX3VybCA9IFwiZmlsZTovLy9zZXNzaW9ucy9icmF2ZS1pbnRlbGxpZ2VudC1wYXN0ZXVyL21udC9yb2Nrb3RhL3JvY2tvdGEvcm9ja290YV9lY29ub21pY3Mvcm9ja290YV9lY29ub21pY3Mvdml0ZS5jb25maWcudHNcIjtpbXBvcnQgeyBkZWZpbmVDb25maWcgfSBmcm9tICd2aXRlJ1xuaW1wb3J0IHJlYWN0IGZyb20gJ0B2aXRlanMvcGx1Z2luLXJlYWN0J1xuaW1wb3J0IHsgVml0ZVBXQSB9IGZyb20gJ3ZpdGUtcGx1Z2luLXB3YSdcblxuLy8gaHR0cHM6Ly92aXRlanMuZGV2L2NvbmZpZy9cbmV4cG9ydCBkZWZhdWx0IGRlZmluZUNvbmZpZyh7XG4gIHBsdWdpbnM6IFtcbiAgICByZWFjdCgpLFxuICAgIFZpdGVQV0Eoe1xuICAgICAgcmVnaXN0ZXJUeXBlOiAnYXV0b1VwZGF0ZScsXG4gICAgICAvLyBQcmVjYWNoZSBvbmx5IHRoZSBhcHAgc2hlbGwgKyBpY29ucyAoTk9UIHRoZSBsYXJnZSBQREZzL2ltYWdlcyBpbiBwdWJsaWMvKS5cbiAgICAgIGluY2x1ZGVBc3NldHM6IFtcbiAgICAgICAgJ2FwcGxlLXRvdWNoLWljb24ucG5nJyxcbiAgICAgICAgJ3JvY2t3ZWxsX2ljb25fMTkyLnBuZycsXG4gICAgICAgICdyb2Nrd2VsbF9pY29uXzUxMi5wbmcnLFxuICAgICAgICAncm9ja3dlbGxfaWNvbl9tYXNrYWJsZV81MTIucG5nJyxcbiAgICAgICAgJ3JvY2t3ZWxsX2ljb24uc3ZnJyxcbiAgICAgIF0sXG4gICAgICBtYW5pZmVzdDoge1xuICAgICAgICBuYW1lOiAnUm9ja290YScsXG4gICAgICAgIHNob3J0X25hbWU6ICdSb2Nrb3RhJyxcbiAgICAgICAgZGVzY3JpcHRpb246ICdSb2Nrb3RhIFx1MjAxNCB0YXNrcywgc2NoZWR1bGUsIGFuZCBjYWxlbmRhcicsXG4gICAgICAgIHRoZW1lX2NvbG9yOiAnIzAwODA4MCcsXG4gICAgICAgIGJhY2tncm91bmRfY29sb3I6ICcjZmZmZmZmJyxcbiAgICAgICAgZGlzcGxheTogJ3N0YW5kYWxvbmUnLFxuICAgICAgICBvcmllbnRhdGlvbjogJ3BvcnRyYWl0JyxcbiAgICAgICAgc3RhcnRfdXJsOiAnL20nLFxuICAgICAgICBzY29wZTogJy8nLFxuICAgICAgICBpY29uczogW1xuICAgICAgICAgIHsgc3JjOiAnL3JvY2t3ZWxsX2ljb25fMTkyLnBuZycsIHNpemVzOiAnMTkyeDE5MicsIHR5cGU6ICdpbWFnZS9wbmcnLCBwdXJwb3NlOiAnYW55JyB9LFxuICAgICAgICAgIHsgc3JjOiAnL3JvY2t3ZWxsX2ljb25fNTEyLnBuZycsIHNpemVzOiAnNTEyeDUxMicsIHR5cGU6ICdpbWFnZS9wbmcnLCBwdXJwb3NlOiAnYW55JyB9LFxuICAgICAgICAgIHsgc3JjOiAnL3JvY2t3ZWxsX2ljb25fbWFza2FibGVfNTEyLnBuZycsIHNpemVzOiAnNTEyeDUxMicsIHR5cGU6ICdpbWFnZS9wbmcnLCBwdXJwb3NlOiAnbWFza2FibGUnIH0sXG4gICAgICAgIF0sXG4gICAgICB9LFxuICAgICAgd29ya2JveDoge1xuICAgICAgICAvLyBTaGVsbCBvbmx5IFx1MjAxNCBrZWVwcyB0aGUgcHJlY2FjaGUgc21hbGwgYW5kIGZhc3QuXG4gICAgICAgIGdsb2JQYXR0ZXJuczogWycqKi8qLntqcyxjc3MsaHRtbH0nXSxcbiAgICAgICAgbmF2aWdhdGVGYWxsYmFjazogJy9pbmRleC5odG1sJyxcbiAgICAgICAgLy8gTGl2ZSBkYXRhIGZyb20gdGhlIGJhY2tlbmQ6IG5ldHdvcmstZmlyc3Qgc28gdGFza3Mvc2NoZWR1bGUvY2FsZW5kYXIgYXJlIGZyZXNoLFxuICAgICAgICAvLyB3aXRoIGEgc2hvcnQgY2FjaGUgZmFsbGJhY2sgaWYgb2ZmbGluZS5cbiAgICAgICAgcnVudGltZUNhY2hpbmc6IFtcbiAgICAgICAgICB7XG4gICAgICAgICAgICB1cmxQYXR0ZXJuOiAoeyB1cmwgfSkgPT4gdXJsLm9yaWdpbiA9PT0gJ2h0dHBzOi8vcm9ja290YS1iYWNrZW5kLm9ucmVuZGVyLmNvbScsXG4gICAgICAgICAgICBoYW5kbGVyOiAnTmV0d29ya0ZpcnN0JyxcbiAgICAgICAgICAgIG9wdGlvbnM6IHtcbiAgICAgICAgICAgICAgY2FjaGVOYW1lOiAncm9ja290YS1hcGknLFxuICAgICAgICAgICAgICBuZXR3b3JrVGltZW91dFNlY29uZHM6IDEwLFxuICAgICAgICAgICAgICBleHBpcmF0aW9uOiB7IG1heEVudHJpZXM6IDEyMCwgbWF4QWdlU2Vjb25kczogNjAgKiA2MCAqIDI0IH0sXG4gICAgICAgICAgICAgIGNhY2hlYWJsZVJlc3BvbnNlOiB7IHN0YXR1c2VzOiBbMCwgMjAwXSB9LFxuICAgICAgICAgICAgfSxcbiAgICAgICAgICB9LFxuICAgICAgICBdLFxuICAgICAgfSxcbiAgICB9KSxcbiAgXSxcbn0pXG4iXSwKICAibWFwcGluZ3MiOiAiO0FBQW1jLFNBQVMsb0JBQW9CO0FBQ2hlLE9BQU8sV0FBVztBQUNsQixTQUFTLGVBQWU7QUFHeEIsSUFBTyxzQkFBUSxhQUFhO0FBQUEsRUFDMUIsU0FBUztBQUFBLElBQ1AsTUFBTTtBQUFBLElBQ04sUUFBUTtBQUFBLE1BQ04sY0FBYztBQUFBO0FBQUEsTUFFZCxlQUFlO0FBQUEsUUFDYjtBQUFBLFFBQ0E7QUFBQSxRQUNBO0FBQUEsUUFDQTtBQUFBLFFBQ0E7QUFBQSxNQUNGO0FBQUEsTUFDQSxVQUFVO0FBQUEsUUFDUixNQUFNO0FBQUEsUUFDTixZQUFZO0FBQUEsUUFDWixhQUFhO0FBQUEsUUFDYixhQUFhO0FBQUEsUUFDYixrQkFBa0I7QUFBQSxRQUNsQixTQUFTO0FBQUEsUUFDVCxhQUFhO0FBQUEsUUFDYixXQUFXO0FBQUEsUUFDWCxPQUFPO0FBQUEsUUFDUCxPQUFPO0FBQUEsVUFDTCxFQUFFLEtBQUssMEJBQTBCLE9BQU8sV0FBVyxNQUFNLGFBQWEsU0FBUyxNQUFNO0FBQUEsVUFDckYsRUFBRSxLQUFLLDBCQUEwQixPQUFPLFdBQVcsTUFBTSxhQUFhLFNBQVMsTUFBTTtBQUFBLFVBQ3JGLEVBQUUsS0FBSyxtQ0FBbUMsT0FBTyxXQUFXLE1BQU0sYUFBYSxTQUFTLFdBQVc7QUFBQSxRQUNyRztBQUFBLE1BQ0Y7QUFBQSxNQUNBLFNBQVM7QUFBQTtBQUFBLFFBRVAsY0FBYyxDQUFDLG9CQUFvQjtBQUFBLFFBQ25DLGtCQUFrQjtBQUFBO0FBQUE7QUFBQSxRQUdsQixnQkFBZ0I7QUFBQSxVQUNkO0FBQUEsWUFDRSxZQUFZLENBQUMsRUFBRSxJQUFJLE1BQU0sSUFBSSxXQUFXO0FBQUEsWUFDeEMsU0FBUztBQUFBLFlBQ1QsU0FBUztBQUFBLGNBQ1AsV0FBVztBQUFBLGNBQ1gsdUJBQXVCO0FBQUEsY0FDdkIsWUFBWSxFQUFFLFlBQVksS0FBSyxlQUFlLEtBQUssS0FBSyxHQUFHO0FBQUEsY0FDM0QsbUJBQW1CLEVBQUUsVUFBVSxDQUFDLEdBQUcsR0FBRyxFQUFFO0FBQUEsWUFDMUM7QUFBQSxVQUNGO0FBQUEsUUFDRjtBQUFBLE1BQ0Y7QUFBQSxJQUNGLENBQUM7QUFBQSxFQUNIO0FBQ0YsQ0FBQzsiLAogICJuYW1lcyI6IFtdCn0K
