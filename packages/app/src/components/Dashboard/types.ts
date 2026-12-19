/** Worker row shape shared by the dashboard panels (kept out of WorkersPanel to avoid an import cycle). */
export interface DashboardWorker {
  id: string;
  name: string;
  isActive: boolean;
  createdAt: string;
  category: { id: string; name: string };
}
