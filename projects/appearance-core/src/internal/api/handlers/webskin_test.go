package handlers

import "testing"

func TestSkinPickerSettingsSave(t *testing.T) {
	settings := &fakeServerSettingsStore{values: map[string]string{"branding.accent_color": "#ec4899"}}
	h := &AdminHandler{SettingsRepo: settings}
	for _, value := range []string{"abyss", ""} {
		result, err := h.UpdateAdminSettings(t.Context(), map[string]string{"branding.web_skin": value}, nil)
		if err != nil {
			t.Fatal(err)
		}
		if settings.values["branding.web_skin"] != value || settings.values["branding.accent_color"] != "#ec4899" || result.RestartRequired {
			t.Fatalf("skin=%q not saved independently", value)
		}
	}
}
