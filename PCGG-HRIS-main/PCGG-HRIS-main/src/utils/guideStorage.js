/**
 * Guide Storage Utility
 * 
 * Manages localStorage persistence for PageGuide toggle states.
 * Provides graceful degradation when localStorage is unavailable.
 */

export const GuideStorage = {
  /**
   * Get the expanded state for a page guide
   * @param {string} pageId - The page identifier
   * @returns {boolean|null} - true if expanded, false if collapsed, null if not set
   */
  getExpandedState(pageId) {
    try {
      const key = `pageGuide_${pageId}`;
      const value = localStorage.getItem(key);
      if (value === null) return null;
      return value === 'expanded';
    } catch (error) {
      console.info('PageGuide: localStorage unavailable');
      return null;
    }
  },

  /**
   * Set the expanded state for a page guide
   * @param {string} pageId - The page identifier
   * @param {boolean} isExpanded - The expansion state
   */
  setExpandedState(pageId, isExpanded) {
    try {
      const key = `pageGuide_${pageId}`;
      localStorage.setItem(key, isExpanded ? 'expanded' : 'collapsed');
    } catch (error) {
      console.info('PageGuide: localStorage unavailable, using session state');
    }
  },

  /**
   * Clear all page guide preferences
   */
  clearAll() {
    try {
      const keys = Object.keys(localStorage);
      keys.forEach(key => {
        if (key.startsWith('pageGuide_')) {
          localStorage.removeItem(key);
        }
      });
    } catch (error) {
      console.info('PageGuide: localStorage unavailable');
    }
  }
};
