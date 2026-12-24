// Package resourceid issues opaque identifiers for new persistent records.
// Keep ordering in explicit sequence fields and use separate random secrets
// for sessions, credentials and other capabilities.
package resourceid

import "github.com/google/uuid"

func New() (string, error) {
	id, err := uuid.NewV7()
	if err != nil {
		return "", err
	}
	return id.String(), nil
}
