/** A table asked by a word someone typed. A plain object answers to "constructor" as well; this one only to its own words. */
export const byWord = <T>(rows: Readonly<Record<string, T>>): Readonly<Record<string, T>> => Object.assign(Object.create(null) as Record<string, T>, rows)
