BEGIN;

CREATE TABLE users (
  id uuid PRIMARY KEY,
  google_subject text NOT NULL UNIQUE CHECK (length(google_subject) BETWEEN 3 AND 255),
  email text,
  display_name text NOT NULL CHECK (length(display_name) BETWEEN 2 AND 200),
  profile_image_url text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX users_email_unique_idx ON users (lower(email)) WHERE email IS NOT NULL;

CREATE TABLE staff (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL UNIQUE REFERENCES users(id),
  role text NOT NULL CHECK (role IN ('medical_officer','admin','asha')),
  designation text NOT NULL CHECK (length(designation) BETWEEN 2 AND 120),
  active boolean NOT NULL DEFAULT true,
  removed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE medical_officer_details (
  staff_id uuid PRIMARY KEY REFERENCES staff(id) ON DELETE CASCADE,
  registration_number text NOT NULL CHECK (length(registration_number) BETWEEN 2 AND 80),
  council text CHECK (council IS NULL OR length(council) BETWEEN 2 AND 120),
  qualification text CHECK (qualification IS NULL OR length(qualification) BETWEEN 2 AND 120),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (council, registration_number)
);

CREATE TABLE asha_areas (
  id uuid PRIMARY KEY,
  staff_id uuid NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  village_ward text NOT NULL CHECK (length(village_ward) BETWEEN 2 AND 120),
  subcentre text CHECK (subcentre IS NULL OR length(subcentre) BETWEEN 2 AND 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (staff_id, village_ward)
);

CREATE TABLE patients (
  id uuid PRIMARY KEY,
  patient_number text NOT NULL UNIQUE CHECK (length(patient_number) BETWEEN 3 AND 64),
  alerts jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(alerts) = 'array'),
  registered_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE patient_identity (
  patient_id uuid PRIMARY KEY REFERENCES patients(id) ON DELETE CASCADE,
  display_name text NOT NULL CHECK (length(display_name) BETWEEN 2 AND 200),
  profile_image_url text,
  date_of_birth date,
  sex text NOT NULL CHECK (sex IN ('female','male','intersex','not_recorded')),
  phone text,
  address text,
  identification_marks jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(identification_marks) = 'array'),
  registration jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(registration) = 'object'),
  age_years integer CHECK (age_years IS NULL OR age_years BETWEEN 0 AND 130),
  age_recorded_on date,
  age_is_estimate boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT patient_identity_age_recorded CHECK ((age_years IS NULL) = (age_recorded_on IS NULL))
);

CREATE TABLE patient_background (
  patient_id uuid PRIMARY KEY REFERENCES patients(id) ON DELETE CASCADE,
  past_illness text CHECK (past_illness IS NULL OR length(past_illness) <= 4000),
  medications text CHECK (medications IS NULL OR length(medications) <= 4000),
  allergies text CHECK (allergies IS NULL OR length(allergies) <= 4000),
  updated_by uuid NOT NULL REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE care_team (
  patient_id uuid NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL REFERENCES staff(id),
  reason text NOT NULL CHECK (reason IN ('registered','assigned','referred')),
  since timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (patient_id, staff_id)
);

CREATE TABLE patient_audit_events (
  id uuid PRIMARY KEY,
  patient_id uuid NOT NULL REFERENCES patients(id),
  sequence_no integer NOT NULL CHECK (sequence_no >= 0),
  actor_id uuid NOT NULL REFERENCES users(id),
  event_type text NOT NULL,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  previous_hash text NOT NULL,
  event_hash text NOT NULL CHECK (event_hash ~ '^[0-9a-f]{64}$'),
  occurred_at timestamptz NOT NULL,
  UNIQUE (patient_id, sequence_no)
);

CREATE TABLE cases (
  id uuid PRIMARY KEY,
  patient_id uuid NOT NULL REFERENCES patients(id),
  kind text NOT NULL CHECK (kind IN ('assault','road_traffic','poisoning','burns','sexual_violence','pregnancy')),
  reference text NOT NULL UNIQUE CHECK (length(reference) BETWEEN 3 AND 80),
  responsible_staff_id uuid NOT NULL REFERENCES staff(id),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_review','provisional','final','closed')),
  workflow_version text NOT NULL CHECK (workflow_version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  CHECK ((status = 'closed') = (closed_at IS NOT NULL))
);

CREATE TABLE case_incidents (
  case_id uuid PRIMARY KEY REFERENCES cases(id) ON DELETE CASCADE,
  alleged_history text CHECK (alleged_history IS NULL OR length(alleged_history) <= 8000),
  history_source text CHECK (history_source IS NULL OR length(history_source) <= 300),
  informant_name text CHECK (informant_name IS NULL OR length(informant_name) <= 200),
  informant_relation text CHECK (informant_relation IS NULL OR length(informant_relation) <= 120),
  occurred_at timestamptz,
  place text CHECK (place IS NULL OR length(place) <= 500),
  circumstances text CHECK (circumstances IS NULL OR length(circumstances) <= 8000),
  prior_care text CHECK (prior_care IS NULL OR length(prior_care) <= 4000),
  extra jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(extra) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE case_sections (
  case_id uuid NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  section text NOT NULL CHECK (section = 'consent_evidence'),
  fields jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(fields) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (case_id, section)
);

CREATE TABLE visits (
  id uuid PRIMARY KEY,
  case_id uuid NOT NULL REFERENCES cases(id),
  seen_by_staff_id uuid NOT NULL REFERENCES staff(id),
  arrived_at timestamptz NOT NULL,
  place text NOT NULL DEFAULT 'hospital' CHECK (place IN ('hospital','home','village','other')),
  examined_at timestamptz,
  completed_at timestamptz,
  external_doctor text CHECK (external_doctor IS NULL OR length(external_doctor) BETWEEN 2 AND 300),
  arrival jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(arrival) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE visit_observations (
  visit_id uuid PRIMARY KEY REFERENCES visits(id) ON DELETE CASCADE,
  case_id uuid NOT NULL REFERENCES cases(id),
  fields jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(fields) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE visit_actions (
  visit_id uuid PRIMARY KEY REFERENCES visits(id) ON DELETE CASCADE,
  case_id uuid NOT NULL REFERENCES cases(id),
  fields jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(fields) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE visit_doses (
  id uuid PRIMARY KEY,
  case_id uuid NOT NULL REFERENCES cases(id),
  visit_id uuid NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position >= 1),
  product text NOT NULL CHECK (length(product) BETWEEN 1 AND 200),
  dose_date date NOT NULL,
  dose text NOT NULL CHECK (length(dose) BETWEEN 1 AND 200),
  source text NOT NULL CHECK (length(source) BETWEEN 1 AND 200),
  removed_at timestamptz,
  UNIQUE (visit_id, position)
);

CREATE TABLE injuries (
  id uuid PRIMARY KEY,
  case_id uuid NOT NULL REFERENCES cases(id),
  number integer NOT NULL CHECK (number >= 1),
  injury_type text CHECK (injury_type IS NULL OR length(injury_type) BETWEEN 2 AND 120),
  region text CHECK (region IS NULL OR length(region) BETWEEN 2 AND 200),
  side text CHECK (side IS NULL OR side IN ('left','right','midline','bilateral')),
  nature text CHECK (nature IS NULL OR nature IN ('simple','grievous','dangerous_to_life','kept_under_observation','opinion_reserved')),
  weapon text CHECK (weapon IS NULL OR length(weapon) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz,
  UNIQUE (case_id, number)
);

CREATE TABLE injury_findings (
  id uuid PRIMARY KEY,
  case_id uuid NOT NULL REFERENCES cases(id),
  visit_id uuid NOT NULL REFERENCES visits(id),
  injury_id uuid NOT NULL REFERENCES injuries(id),
  length_cm numeric CHECK (length_cm IS NULL OR length_cm >= 0),
  width_cm numeric CHECK (width_cm IS NULL OR width_cm >= 0),
  depth_cm numeric CHECK (depth_cm IS NULL OR depth_cm >= 0),
  depth_desc text CHECK (depth_desc IS NULL OR length(depth_desc) <= 300),
  age_desc text CHECK (age_desc IS NULL OR length(age_desc) <= 300),
  site_detail text CHECK (site_detail IS NULL OR length(site_detail) <= 500),
  notes jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(notes) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (visit_id, injury_id)
);

CREATE TABLE consents (
  id uuid PRIMARY KEY,
  case_id uuid NOT NULL REFERENCES cases(id),
  visit_id uuid NOT NULL REFERENCES visits(id),
  staff_id uuid NOT NULL REFERENCES staff(id),
  procedure text NOT NULL CHECK (length(procedure) BETWEEN 2 AND 200),
  decision text NOT NULL CHECK (decision IN ('given','refused','withdrawn')),
  given_by text NOT NULL CHECK (length(given_by) BETWEEN 2 AND 200),
  relation text CHECK (relation IS NULL OR length(relation) <= 120),
  recorded_at timestamptz NOT NULL
);

CREATE TABLE evidence_items (
  id uuid PRIMARY KEY,
  case_id uuid NOT NULL REFERENCES cases(id),
  visit_id uuid NOT NULL REFERENCES visits(id),
  staff_id uuid NOT NULL REFERENCES staff(id),
  item_type text NOT NULL CHECK (length(item_type) BETWEEN 2 AND 120),
  description text CHECK (description IS NULL OR length(description) <= 4000),
  seal_reference text CHECK (seal_reference IS NULL OR length(seal_reference) <= 120),
  collected_at timestamptz NOT NULL
);

CREATE TABLE custody_transfers (
  id uuid PRIMARY KEY,
  case_id uuid NOT NULL REFERENCES cases(id),
  evidence_item_id uuid NOT NULL REFERENCES evidence_items(id),
  staff_id uuid NOT NULL REFERENCES staff(id),
  handed_to text NOT NULL CHECK (length(handed_to) BETWEEN 2 AND 300),
  receipt_reference text CHECK (receipt_reference IS NULL OR length(receipt_reference) <= 120),
  handed_at timestamptz NOT NULL
);

CREATE TABLE police_intimations (
  id uuid PRIMARY KEY,
  case_id uuid NOT NULL UNIQUE REFERENCES cases(id),
  station text CHECK (station IS NULL OR length(station) <= 200),
  district text CHECK (district IS NULL OR length(district) <= 200),
  reference text CHECK (reference IS NULL OR length(reference) <= 120),
  officer text CHECK (officer IS NULL OR length(officer) <= 200),
  notified_at timestamptz,
  requisition text CHECK (requisition IS NULL OR length(requisition) <= 4000),
  staff_id uuid NOT NULL REFERENCES staff(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE referrals (
  id uuid PRIMARY KEY,
  case_id uuid NOT NULL REFERENCES cases(id),
  visit_id uuid NOT NULL REFERENCES visits(id),
  staff_id uuid NOT NULL REFERENCES staff(id),
  to_staff_id uuid REFERENCES staff(id),
  to_facility text CHECK (to_facility IS NULL OR length(to_facility) BETWEEN 2 AND 300),
  reason text CHECK (reason IS NULL OR length(reason) <= 2000),
  referred_at timestamptz NOT NULL,
  CHECK (to_staff_id IS NOT NULL OR to_facility IS NOT NULL)
);

CREATE TABLE case_audit_events (
  id uuid PRIMARY KEY,
  case_id uuid NOT NULL REFERENCES cases(id),
  sequence_no integer NOT NULL CHECK (sequence_no >= 0),
  actor_id uuid NOT NULL REFERENCES users(id),
  actor_type text NOT NULL,
  event_type text NOT NULL,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  previous_hash text NOT NULL,
  event_hash text NOT NULL CHECK (event_hash ~ '^[0-9a-f]{64}$'),
  occurred_at timestamptz NOT NULL,
  UNIQUE (case_id, sequence_no)
);

CREATE TABLE report_versions (
  id uuid PRIMARY KEY,
  case_id uuid NOT NULL REFERENCES cases(id),
  version integer NOT NULL CHECK (version >= 1),
  kind text NOT NULL CHECK (kind IN ('provisional','final','supplementary')),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  rendered_html text NOT NULL,
  audit_head text NOT NULL CHECK (audit_head ~ '^[0-9a-f]{64}$'),
  signed_by uuid NOT NULL REFERENCES staff(id),
  signed_at timestamptz NOT NULL,
  UNIQUE (case_id, version)
);

CREATE TABLE api_idempotency (
  user_id uuid NOT NULL REFERENCES users(id),
  idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 8 AND 128),
  request_hash text NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  response_body jsonb NOT NULL CHECK (jsonb_typeof(response_body) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, idempotency_key)
);

CREATE TABLE voice_chats (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  started_at timestamptz NOT NULL,
  revision bigint NOT NULL,
  conversation jsonb NOT NULL
);

CREATE INDEX patient_identity_name_idx ON patient_identity (lower(display_name) text_pattern_ops);
CREATE INDEX patient_creator_idx ON patients (registered_by);
CREATE INDEX care_team_staff_idx ON care_team (staff_id);
CREATE INDEX cases_patient_idx ON cases (patient_id);
CREATE INDEX cases_responsible_idx ON cases (responsible_staff_id);
CREATE INDEX visits_case_idx ON visits (case_id, arrived_at);
CREATE INDEX api_idempotency_created_idx ON api_idempotency (user_id, created_at DESC);
CREATE INDEX voice_chats_recent_idx ON voice_chats (user_id, started_at DESC);

CREATE FUNCTION app_current_user_id() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::uuid
$$;

CREATE FUNCTION app_is_active_staff() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT EXISTS (SELECT 1 FROM staff s JOIN users u ON u.id=s.user_id
    WHERE s.user_id=app_current_user_id() AND s.active AND s.removed_at IS NULL AND u.active)
$$;

CREATE FUNCTION app_can_manage_staff() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT EXISTS (SELECT 1 FROM staff s JOIN users u ON u.id=s.user_id
    WHERE s.user_id=app_current_user_id() AND s.role='medical_officer'
      AND s.active AND s.removed_at IS NULL AND u.active)
$$;

CREATE FUNCTION app_is_own_staff(staff_to_check uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT EXISTS (SELECT 1 FROM staff s WHERE s.id=staff_to_check AND s.user_id=app_current_user_id()
    AND s.role IN ('medical_officer','asha') AND s.active AND s.removed_at IS NULL)
$$;

CREATE FUNCTION app_is_care_team(patient_to_check uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT EXISTS (SELECT 1 FROM care_team ct JOIN staff s ON s.id=ct.staff_id JOIN users u ON u.id=s.user_id
    WHERE ct.patient_id=patient_to_check AND s.user_id=app_current_user_id()
      AND s.active AND s.removed_at IS NULL AND u.active)
$$;

CREATE FUNCTION app_can_open_case(case_to_check uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT EXISTS (SELECT 1 FROM cases c JOIN staff s ON s.user_id=app_current_user_id() JOIN users u ON u.id=s.user_id
    WHERE c.id=case_to_check AND s.active AND s.removed_at IS NULL AND u.active
      AND (c.responsible_staff_id=s.id OR EXISTS (SELECT 1 FROM referrals r WHERE r.case_id=c.id AND r.to_staff_id=s.id)))
$$;

CREATE FUNCTION app_staff_sign_in() RETURNS TABLE(user_id uuid, display_name text, profile_image_url text, staff_role text, active boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT s.user_id,u.display_name,u.profile_image_url,s.role,(s.active AND u.active)
  FROM staff s JOIN users u ON u.id=s.user_id WHERE s.removed_at IS NULL
$$;

CREATE FUNCTION resolve_google_principal(subject_to_resolve text)
RETURNS TABLE(user_id uuid, role text, display_name text, profile_image_url text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT u.id, CASE s.role WHEN 'medical_officer' THEN 'doctor' WHEN 'admin' THEN 'administrator' ELSE 'asha' END,
    u.display_name,u.profile_image_url
  FROM users u JOIN staff s ON s.user_id=u.id
  WHERE u.google_subject=subject_to_resolve AND u.active AND s.active AND s.removed_at IS NULL
  LIMIT 1
$$;

CREATE FUNCTION reject_append_only_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION '% is append-only',TG_TABLE_NAME USING ERRCODE='55000'; END
$$;

CREATE FUNCTION validate_case_audit_chain() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE last_sequence integer; last_hash text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('case:'||NEW.case_id::text,0));
  SELECT sequence_no,event_hash INTO last_sequence,last_hash FROM case_audit_events WHERE case_id=NEW.case_id ORDER BY sequence_no DESC LIMIT 1;
  IF last_sequence IS NULL THEN
    IF NEW.sequence_no<>0 OR NEW.previous_hash<>'' THEN RAISE EXCEPTION 'first case audit event must have sequence 0 and an empty previous hash'; END IF;
  ELSIF NEW.sequence_no<>last_sequence+1 OR NEW.previous_hash IS DISTINCT FROM last_hash THEN RAISE EXCEPTION 'case audit chain is not contiguous';
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION validate_patient_audit_chain() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE last_sequence integer; last_hash text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('patient:'||NEW.patient_id::text,0));
  SELECT sequence_no,event_hash INTO last_sequence,last_hash FROM patient_audit_events WHERE patient_id=NEW.patient_id ORDER BY sequence_no DESC LIMIT 1;
  IF last_sequence IS NULL THEN
    IF NEW.sequence_no<>0 OR NEW.previous_hash<>'' THEN RAISE EXCEPTION 'first patient audit event must have sequence 0 and an empty previous hash'; END IF;
  ELSIF NEW.sequence_no<>last_sequence+1 OR NEW.previous_hash IS DISTINCT FROM last_hash THEN RAISE EXCEPTION 'patient audit chain is not contiguous';
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION require_valid_report_signer() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM staff s JOIN cases c ON c.id=NEW.case_id
    WHERE s.id=NEW.signed_by AND s.active AND s.removed_at IS NULL
      AND (s.role='medical_officer' OR (c.kind='pregnancy' AND s.role='asha'))) THEN
    RAISE EXCEPTION 'report signer is not authorised' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION add_referred_to_care_team() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NEW.to_staff_id IS NOT NULL THEN
    INSERT INTO care_team(patient_id,staff_id,reason)
      SELECT c.patient_id,NEW.to_staff_id,'referred' FROM cases c WHERE c.id=NEW.case_id ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION validate_visit_case() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM visits v WHERE v.id=NEW.visit_id AND v.case_id=NEW.case_id) THEN
    RAISE EXCEPTION 'visit does not belong to case' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION validate_injury_case() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM injuries i WHERE i.id=NEW.injury_id AND i.case_id=NEW.case_id) THEN
    RAISE EXCEPTION 'injury does not belong to case' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER patient_audit_chain_guard BEFORE INSERT ON patient_audit_events FOR EACH ROW EXECUTE FUNCTION validate_patient_audit_chain();
CREATE TRIGGER patient_audit_append_only BEFORE UPDATE OR DELETE ON patient_audit_events FOR EACH ROW EXECUTE FUNCTION reject_append_only_mutation();
CREATE TRIGGER case_audit_chain_guard BEFORE INSERT ON case_audit_events FOR EACH ROW EXECUTE FUNCTION validate_case_audit_chain();
CREATE TRIGGER case_audit_append_only BEFORE UPDATE OR DELETE ON case_audit_events FOR EACH ROW EXECUTE FUNCTION reject_append_only_mutation();
CREATE TRIGGER custody_transfers_append_only BEFORE UPDATE OR DELETE ON custody_transfers FOR EACH ROW EXECUTE FUNCTION reject_append_only_mutation();
CREATE TRIGGER report_versions_append_only BEFORE UPDATE OR DELETE ON report_versions FOR EACH ROW EXECUTE FUNCTION reject_append_only_mutation();
CREATE TRIGGER report_versions_signer BEFORE INSERT ON report_versions FOR EACH ROW EXECUTE FUNCTION require_valid_report_signer();
CREATE TRIGGER referrals_care_team AFTER INSERT ON referrals FOR EACH ROW EXECUTE FUNCTION add_referred_to_care_team();
CREATE TRIGGER consents_visit_case BEFORE INSERT OR UPDATE ON consents FOR EACH ROW EXECUTE FUNCTION validate_visit_case();
CREATE TRIGGER evidence_visit_case BEFORE INSERT OR UPDATE ON evidence_items FOR EACH ROW EXECUTE FUNCTION validate_visit_case();
CREATE TRIGGER findings_visit_case BEFORE INSERT OR UPDATE ON injury_findings FOR EACH ROW EXECUTE FUNCTION validate_visit_case();
CREATE TRIGGER findings_injury_case BEFORE INSERT OR UPDATE ON injury_findings FOR EACH ROW EXECUTE FUNCTION validate_injury_case();
CREATE TRIGGER referrals_visit_case BEFORE INSERT OR UPDATE ON referrals FOR EACH ROW EXECUTE FUNCTION validate_visit_case();
CREATE TRIGGER observations_visit_case BEFORE INSERT OR UPDATE ON visit_observations FOR EACH ROW EXECUTE FUNCTION validate_visit_case();
CREATE TRIGGER actions_visit_case BEFORE INSERT OR UPDATE ON visit_actions FOR EACH ROW EXECUTE FUNCTION validate_visit_case();
CREATE TRIGGER doses_visit_case BEFORE INSERT OR UPDATE ON visit_doses FOR EACH ROW EXECUTE FUNCTION validate_visit_case();

DO $$ DECLARE table_name text; BEGIN
  FOREACH table_name IN ARRAY ARRAY['api_idempotency','asha_areas','care_team','case_audit_events','case_incidents','case_sections','cases','consents','custody_transfers','evidence_items','injuries','injury_findings','medical_officer_details','patient_audit_events','patient_background','patient_identity','patients','police_intimations','referrals','report_versions','staff','visit_actions','visit_doses','visit_observations','visits','voice_chats']
  LOOP EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',table_name); EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',table_name); END LOOP;
END $$;

CREATE POLICY idempotency_owner ON api_idempotency USING (user_id=app_current_user_id()) WITH CHECK (user_id=app_current_user_id());
CREATE POLICY chats_owner ON voice_chats USING (user_id=app_current_user_id()) WITH CHECK (user_id=app_current_user_id());
CREATE POLICY patients_staff ON patients USING (app_is_active_staff()) WITH CHECK (app_is_active_staff());
CREATE POLICY identity_staff ON patient_identity USING (app_is_active_staff()) WITH CHECK (app_is_active_staff());
CREATE POLICY background_care ON patient_background USING (app_is_care_team(patient_id)) WITH CHECK (app_is_care_team(patient_id));
CREATE POLICY patient_audit_read ON patient_audit_events FOR SELECT USING (app_is_care_team(patient_id));
CREATE POLICY patient_audit_append ON patient_audit_events FOR INSERT WITH CHECK (actor_id=app_current_user_id() AND app_is_active_staff());
CREATE POLICY care_team_read ON care_team FOR SELECT USING (app_is_active_staff());
CREATE POLICY care_team_insert ON care_team FOR INSERT WITH CHECK (app_is_active_staff());
CREATE POLICY staff_read ON staff FOR SELECT USING (app_is_active_staff());
CREATE POLICY staff_insert ON staff FOR INSERT WITH CHECK (app_can_manage_staff());
CREATE POLICY staff_update ON staff FOR UPDATE USING (app_can_manage_staff()) WITH CHECK (app_can_manage_staff());
CREATE POLICY staff_delete ON staff FOR DELETE USING (app_can_manage_staff());
CREATE POLICY details_read ON medical_officer_details FOR SELECT USING (app_is_active_staff());
CREATE POLICY details_write ON medical_officer_details USING (app_can_manage_staff()) WITH CHECK (app_can_manage_staff());
CREATE POLICY areas_read ON asha_areas FOR SELECT USING (app_is_active_staff());
CREATE POLICY areas_write ON asha_areas USING (app_can_manage_staff()) WITH CHECK (app_can_manage_staff());
CREATE POLICY cases_read ON cases FOR SELECT USING (app_can_open_case(id));
CREATE POLICY cases_insert ON cases FOR INSERT WITH CHECK (app_is_own_staff(responsible_staff_id));
CREATE POLICY cases_update ON cases FOR UPDATE USING (app_can_open_case(id)) WITH CHECK (app_can_open_case(id));
CREATE POLICY case_incident_access ON case_incidents USING (app_can_open_case(case_id)) WITH CHECK (app_can_open_case(case_id));
CREATE POLICY case_section_access ON case_sections USING (app_can_open_case(case_id)) WITH CHECK (app_can_open_case(case_id));
CREATE POLICY case_audit_access ON case_audit_events USING (app_can_open_case(case_id)) WITH CHECK (app_can_open_case(case_id));
CREATE POLICY visits_access ON visits USING (app_can_open_case(case_id)) WITH CHECK (app_can_open_case(case_id));
CREATE POLICY observations_access ON visit_observations USING (app_can_open_case(case_id)) WITH CHECK (app_can_open_case(case_id));
CREATE POLICY actions_access ON visit_actions USING (app_can_open_case(case_id)) WITH CHECK (app_can_open_case(case_id));
CREATE POLICY doses_access ON visit_doses USING (app_can_open_case(case_id)) WITH CHECK (app_can_open_case(case_id));
CREATE POLICY injuries_access ON injuries USING (app_can_open_case(case_id)) WITH CHECK (app_can_open_case(case_id));
CREATE POLICY findings_access ON injury_findings USING (app_can_open_case(case_id)) WITH CHECK (app_can_open_case(case_id));
CREATE POLICY consents_access ON consents USING (app_can_open_case(case_id)) WITH CHECK (app_can_open_case(case_id));
CREATE POLICY evidence_access ON evidence_items USING (app_can_open_case(case_id)) WITH CHECK (app_can_open_case(case_id));
CREATE POLICY custody_access ON custody_transfers USING (app_can_open_case(case_id)) WITH CHECK (app_can_open_case(case_id));
CREATE POLICY police_access ON police_intimations USING (app_can_open_case(case_id)) WITH CHECK (app_can_open_case(case_id));
CREATE POLICY referrals_access ON referrals USING (app_can_open_case(case_id)) WITH CHECK (app_can_open_case(case_id));
CREATE POLICY reports_access ON report_versions USING (app_can_open_case(case_id)) WITH CHECK (app_can_open_case(case_id));

COMMIT;
