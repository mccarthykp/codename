//go:build !noagent && !nomodels

package models

import (
	"encoding/json/jsontext"
	"encoding/json/v2"

	"codename/api/internal/agent"
)

// Each action accepts only its own fields. In particular, an omitted allowance
// is not a reset, an omitted revision is not revision zero, and the only
// action allowed to receive a credential is "key".
func parseChange(raw []byte) (Change, error) {
	var fields map[string]jsontext.Value
	if json.Unmarshal(raw, &fields) != nil {
		return Change{}, agent.ErrRequest
	}
	take := func(name string, dst any) bool {
		value, ok := fields[name]
		if !ok || (value.Kind() == jsontext.KindNull && name != "allowanceMicroUsd") {
			return false
		}
		delete(fields, name)
		return json.Unmarshal(value, dst, json.RejectUnknownMembers(true)) == nil
	}
	var c Change
	if !take("action", &c.Action) || !take("revision", &c.Revision) || c.Revision < 0 {
		return Change{}, agent.ErrRequest
	}
	var valid bool
	switch c.Action {
	case "power":
		valid = take("enabled", &c.Enabled)
	case "budget":
		valid = take("defaultMicroUsd", &c.Default) && take("workspaceMicroUsd", &c.Cap)
	case "efforts":
		valid = take("effortLevels", &c.Efforts)
	case "seat":
		valid = take("user", &c.User) && take("period", &c.Period) && take("paused", &c.Paused) &&
			take("allowanceMicroUsd", &c.Allowance) && take("topUpMicroUsd", &c.TopUp)
	case "key":
		valid = take("provider", &c.Provider) && take("key", &c.Key)
	case "remove":
		valid = take("provider", &c.Provider)
	case "configure":
		var config struct {
			Enabled *bool               `json:"enabled"`
			Models  []string            `json:"models"`
			Roles   map[string][]string `json:"roles"`
		}
		valid = take("provider", &c.Provider) && take("config", &config) && config.Enabled != nil &&
			config.Models != nil && config.Roles != nil
		if valid {
			c.Config = &Provider{Enabled: *config.Enabled, Models: config.Models, Roles: config.Roles}
		}
	}
	if !valid || len(fields) != 0 {
		return Change{}, agent.ErrRequest
	}
	return c, nil
}
