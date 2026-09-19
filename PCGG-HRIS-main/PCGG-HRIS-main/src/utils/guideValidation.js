/**
 * Guide Content Validation Utility
 * 
 * Validates guide content structure to ensure it conforms to the schema
 * defined in the design document.
 * 
 * Requirements: 8.1, 12.3
 */

/**
 * Validates guide content against the defined schema
 * @param {Object} content - The guide content to validate
 * @returns {string[]} - Array of error messages (empty if valid)
 */
export function validateGuideContent(content) {
  const errors = [];

  if (!content || typeof content !== 'object') {
    errors.push('Content must be an object');
    return errors;
  }

  // Validate required fields
  if (!content.title || typeof content.title !== 'string') {
    errors.push('Missing or invalid title');
  }

  if (!content.purpose || typeof content.purpose !== 'string') {
    errors.push('Missing or invalid purpose');
  }

  // Validate optional fields
  if (content.workflows !== undefined) {
    if (!Array.isArray(content.workflows)) {
      errors.push('Workflows must be an array');
    } else {
      content.workflows.forEach((workflow, idx) => {
        if (!workflow.name || typeof workflow.name !== 'string') {
          errors.push(`Workflow ${idx}: missing or invalid name`);
        }
        if (!Array.isArray(workflow.steps)) {
          errors.push(`Workflow ${idx}: steps must be an array`);
        }
        if (workflow.optional !== undefined && typeof workflow.optional !== 'boolean') {
          errors.push(`Workflow ${idx}: optional must be a boolean`);
        }
        if (workflow.requiredRole !== undefined && typeof workflow.requiredRole !== 'string') {
          errors.push(`Workflow ${idx}: requiredRole must be a string`);
        }
      });
    }
  }

  if (content.features !== undefined) {
    if (!Array.isArray(content.features)) {
      errors.push('Features must be an array');
    } else {
      content.features.forEach((feature, idx) => {
        if (!feature.name || typeof feature.name !== 'string') {
          errors.push(`Feature ${idx}: missing or invalid name`);
        }
        if (!feature.description || typeof feature.description !== 'string') {
          errors.push(`Feature ${idx}: missing or invalid description`);
        }
        if (feature.requiredRole !== undefined && typeof feature.requiredRole !== 'string') {
          errors.push(`Feature ${idx}: requiredRole must be a string`);
        }
      });
    }
  }

  if (content.warnings !== undefined) {
    if (!Array.isArray(content.warnings)) {
      errors.push('Warnings must be an array');
    } else {
      content.warnings.forEach((warning, idx) => {
        if (!['critical', 'important', 'info'].includes(warning.type)) {
          errors.push(`Warning ${idx}: invalid type (must be critical, important, or info)`);
        }
        if (!warning.message || typeof warning.message !== 'string') {
          errors.push(`Warning ${idx}: missing or invalid message`);
        }
      });
    }
  }

  if (content.notes !== undefined) {
    if (!Array.isArray(content.notes)) {
      errors.push('Notes must be an array');
    } else {
      content.notes.forEach((note, idx) => {
        if (!note.message || typeof note.message !== 'string') {
          errors.push(`Note ${idx}: missing or invalid message`);
        }
      });
    }
  }

  if (content.roleSpecific !== undefined) {
    if (typeof content.roleSpecific !== 'object' || Array.isArray(content.roleSpecific)) {
      errors.push('roleSpecific must be an object');
    } else {
      Object.keys(content.roleSpecific).forEach(role => {
        const roleContent = content.roleSpecific[role];
        if (typeof roleContent !== 'object') {
          errors.push(`roleSpecific.${role}: must be an object`);
        } else {
          if (roleContent.features !== undefined && !Array.isArray(roleContent.features)) {
            errors.push(`roleSpecific.${role}.features: must be an array`);
          }
          if (roleContent.workflows !== undefined && !Array.isArray(roleContent.workflows)) {
            errors.push(`roleSpecific.${role}.workflows: must be an array`);
          }
          if (roleContent.notes !== undefined && !Array.isArray(roleContent.notes)) {
            errors.push(`roleSpecific.${role}.notes: must be an array`);
          }
        }
      });
    }
  }

  return errors;
}

/**
 * Checks if guide content is valid (has no validation errors)
 * @param {Object} content - The guide content to validate
 * @returns {boolean} - true if valid, false otherwise
 */
export function isValidGuideContent(content) {
  return validateGuideContent(content).length === 0;
}

/**
 * Validates all guide content in a collection
 * @param {Object} guideCollection - Object with pageId keys and guide content values
 * @returns {Object} - Object with pageId keys and error arrays as values
 */
export function validateAllGuideContent(guideCollection) {
  const results = {};

  if (!guideCollection || typeof guideCollection !== 'object') {
    return { _error: ['Guide collection must be an object'] };
  }

  Object.keys(guideCollection).forEach(pageId => {
    const errors = validateGuideContent(guideCollection[pageId]);
    if (errors.length > 0) {
      results[pageId] = errors;
    }
  });

  return results;
}
