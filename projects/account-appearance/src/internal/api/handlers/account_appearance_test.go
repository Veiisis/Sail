package handlers

import (
	"encoding/json"
	"github.com/Silo-Server/silo-server/internal/userstore"
	"testing"
)

func TestAccountAppearance(t *testing.T) {
	h, _ := newValuesTestHandler(t)
	ctx := t.Context()
	r := SettingIdentityRequest{Key: "ui.web_skin", Scope: "account", ActiveProfileID: "profile-1"}
	if _, err := h.SetSettingValue(ctx, 1, r, json.RawMessage(`"sinclair"`)); err != nil {
		t.Fatal(err)
	}
	r.ActiveProfileID = ""
	f := userstore.AdminSettingValueFilter{Scope: "account", Keys: []string{"ui.web_skin", "ui.bar_height"}}
	rows, _, err := h.ListAdminAccountSettingsFiltered(ctx, 1, f, userstore.SettingIdentity{}, 20)
	if err != nil || len(rows) != 1 {
		t.Fatal(err, rows)
	}
	if _, err := h.SetAdminAccountSetting(ctx, 1, r, json.RawMessage(`"invalid"`)); err == nil {
		t.Fatal("unknown skin")
	}
	r.Key = "ui.bar_height"
	if _, err := h.SetAdminAccountSetting(ctx, 1, r, json.RawMessage("26.55")); err != nil {
		t.Fatal(err)
	}
	if _, err := h.SetSettingValue(ctx, 1, r, json.RawMessage("90")); err == nil {
		t.Fatal("invalid height")
	}
	if err := h.DeleteAdminAccountSetting(ctx, 1, r); err != nil {
		t.Fatal(err)
	}
	rows2, err := h.ListSettingValues(ctx, 1, f.Keys, r)
	if err != nil || len(rows2) != 2 || !rows2[0].IsSet || rows2[1].IsSet {
		t.Fatal(err, rows2)
	}
	r.Key = "ui.web_skin"
	r.Scope = "profile"
	r.ActiveProfileID = "profile-1"
	if _, err := h.SetSettingValue(ctx, 1, r, json.RawMessage(`"abyss"`)); err == nil {
		t.Fatal("wrong scope")
	}
}
