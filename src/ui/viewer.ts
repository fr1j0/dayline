import { createContext } from 'react'

/** The signed-in GitHub login, for the parts deep in a card that act only on what is mine; empty before it is known. */
export const Viewer = createContext('')
