export interface IShippingProvider {
  verifyConfiguration(key: unknown): Promise<void>;
  /**
   * Létrehoz egy szállítási azonosítót (Tracker) a szolgáltatónál.
   * Tesztelésnél szimulálja a csomag feladását.
   */
  createTracker(
    orderId: string,
  ): Promise<{ trackingCode: string; trackerId: string }>;
}
