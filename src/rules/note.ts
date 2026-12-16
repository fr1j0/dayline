/** Priority options that count as high, by name. */
const HIGH_PRIORITY = /^(urgent|critical|highest|high|p0)\b/i

export const isHighPriority = (priority: string): boolean => HIGH_PRIORITY.test(priority)
