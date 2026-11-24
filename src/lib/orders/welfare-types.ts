export type WelfareLogEntry = {
  id: string;
  orderId: string;
  loggedById: string;
  loggedByLabel: string;
  tempFahrenheit: number;
  hydrated: boolean;
  activity: string;
  locationNote: string | null;
  createdAt: string;
};

export type MilestoneStep = {
  id: string;
  title: string;
  description: string;
  status: "completed" | "current" | "upcoming";
  timestamp?: string;
  location?: string;
};
