namespace ServiceDeskAPI.Domain.Entities
{
    /// <summary>
    /// A person the Super Admin has set up as a tester (staging only). The roles ticked for them are kept in Keys (comma separated):
    /// case:{unitId}, head:{unitId}, hod:{departmentId}, admin:{unitId}. CurrentKey is the one they are acting as now ("own" = their own place).
    /// SavedJson remembers who held the place before, so it can be handed back when the tester switches away.
    /// </summary>
    public class TesterAccess
    {
        public Guid Id { get; set; }
        public Guid UserId { get; set; }
        public bool IsEnabled { get; set; } = true;
        public string Keys { get; set; } = string.Empty;
        public string CurrentKey { get; set; } = "own";
        public string? SavedJson { get; set; }
        public DateTime EnabledAt { get; set; } = DateTime.UtcNow;
        public Guid? EnabledByUserId { get; set; }
        public DateTime? DisabledAt { get; set; }
        public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    }
}