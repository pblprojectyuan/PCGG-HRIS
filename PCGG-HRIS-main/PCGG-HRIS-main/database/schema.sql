--
-- PostgreSQL database dump
--

\restrict PSqUko0DPVmCERuP6BSdgbT8xR9gYp4LZAzkXnPwXbldkUTEAGNVLpPoGp2CTpD

-- Dumped from database version 18.6
-- Dumped by pg_dump version 18.6

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: hris_live_refresh_signal(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.hris_live_refresh_signal() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  row_data jsonb;
  employee_department text;
  published boolean;
  not_expired boolean;
BEGIN
  IF TG_ARGV[0] = 'password-resets' AND TG_OP = 'UPDATE' AND
     to_jsonb(NEW)->>'status' IS NOT DISTINCT FROM to_jsonb(OLD)->>'status' THEN
    RETURN NULL;
  END IF;
  FOR row_data IN
    SELECT value FROM jsonb_array_elements(
      CASE TG_OP
        WHEN 'INSERT' THEN jsonb_build_array(to_jsonb(NEW))
        WHEN 'DELETE' THEN jsonb_build_array(to_jsonb(OLD))
        ELSE CASE WHEN TG_ARGV[0] = 'internal-reports' THEN jsonb_build_array(to_jsonb(NEW))
             ELSE jsonb_build_array(to_jsonb(OLD), to_jsonb(NEW)) END
      END
    )
  LOOP
    IF TG_ARGV[0] = 'announcements' THEN
      published := COALESCE((row_data->>'is_published')::boolean, false);
      not_expired := row_data->>'expiry_date' IS NULL OR (row_data->>'expiry_date')::date >= CURRENT_DATE;
      PERFORM pg_notify('hris_live_refresh', jsonb_build_object(
        'version', 1, 'topic', 'announcements', 'published', published AND not_expired,
        'audience', row_data->>'target_audience', 'department', row_data->>'department'
      )::text);
    ELSIF TG_ARGV[0] = 'internal-reports' THEN
      PERFORM pg_notify('hris_live_refresh', jsonb_build_object(
        'version', 1, 'topic', 'internal-reports', 'employee', row_data->>'filed_by',
        'excluded', row_data->'subject_emp_ids'
      )::text);
    ELSIF TG_ARGV[0] = 'password-resets' THEN
      PERFORM pg_notify('hris_live_refresh', jsonb_build_object(
        'version', 1, 'topic', 'password-resets'
      )::text);
    ELSIF TG_ARGV[0] = 'announcement-reads' THEN
      PERFORM pg_notify('hris_live_refresh', jsonb_build_object(
        'version', 1, 'topic', 'announcement-reads', 'employee', row_data->>'emp_id'
      )::text);
    ELSE
      SELECT department INTO employee_department FROM employees WHERE emp_id = row_data->>'emp_id';
      PERFORM pg_notify('hris_live_refresh', jsonb_build_object(
        'version', 1, 'topic', TG_ARGV[0], 'employee', row_data->>'emp_id',
        'department', employee_department
      )::text);
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;


--
-- Name: org_guard_plantilla_delete(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.org_guard_plantilla_delete() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM employees WHERE plantilla_id = OLD.id) THEN
    RAISE EXCEPTION 'Vacate the plantilla item before deleting it' USING ERRCODE = '23503';
  END IF;
  RETURN OLD;
END $$;


--
-- Name: org_guard_sub_unit_move(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.org_guard_sub_unit_move() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM employees WHERE deployed_sub_unit_id = OLD.id AND
    (deployed_department_id IS DISTINCT FROM NEW.department_id OR deployed_division_id IS DISTINCT FROM NEW.division_id))
    OR EXISTS (SELECT 1 FROM plantilla_positions WHERE plantilla_sub_unit_id = OLD.id AND
    (plantilla_department_id IS DISTINCT FROM NEW.department_id OR plantilla_division_id IS DISTINCT FROM NEW.division_id)) THEN
    RAISE EXCEPTION 'Reassign linked employees and plantilla items before moving this sub unit' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;


--
-- Name: org_refresh_occupant(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.org_refresh_occupant() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  UPDATE employees SET plantilla_id = NEW.id, updated_at = NOW() WHERE plantilla_id = NEW.id;
  RETURN NULL;
END $$;


--
-- Name: org_sync_employee(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.org_sync_employee() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  seat plantilla_positions%ROWTYPE;
  grade_id integer;
  type_name text;
BEGIN
  IF upper(coalesce(NEW.status, '')) = 'INACTIVE' THEN
    NEW.plantilla_id := NULL;
  END IF;
  IF NEW.plantilla_id IS NOT NULL THEN
    SELECT * INTO seat FROM plantilla_positions WHERE id = NEW.plantilla_id FOR UPDATE;
    IF NOT FOUND OR NOT seat.is_active THEN
      RAISE EXCEPTION 'Plantilla item does not exist or is inactive' USING ERRCODE = '23514';
    END IF;
    NEW.step := coalesce(NEW.step, 1);
    IF NEW.step < 1 OR NEW.step > (CASE WHEN seat.salary_grade = 33 THEN 2 ELSE 8 END) THEN
      RAISE EXCEPTION 'Invalid salary step for plantilla item' USING ERRCODE = '23514';
    END IF;
    SELECT id INTO grade_id FROM salary_grades WHERE grade = seat.salary_grade AND step = NEW.step;
    IF grade_id IS NULL THEN
      RAISE EXCEPTION 'Salary grade and step are not configured' USING ERRCODE = '23514';
    END IF;
    SELECT name INTO type_name FROM employment_types
      WHERE upper(regexp_replace(name, '[ -]', '', 'g')) = upper(regexp_replace(seat.appointment_status, '[ -]', '', 'g'));
    IF type_name IS NULL THEN
      RAISE EXCEPTION 'Appointment status has no employment type mapping' USING ERRCODE = '23514';
    END IF;
    NEW.official_department_id := seat.plantilla_department_id;
    NEW.official_division_id := seat.plantilla_division_id;
    NEW.position := seat.position_title;
    NEW.position_id := NULL;
    NEW.salary_grade_id := grade_id;
    NEW.employee_type := type_name;
  ELSE
    NEW.official_department_id := NULL;
    NEW.official_division_id := NULL;
  END IF;
  PERFORM org_validate_location(NEW.deployed_department_id, NEW.deployed_division_id, NEW.deployed_sub_unit_id);
  IF NEW.deployed_department_id IS NOT NULL THEN
    SELECT name INTO NEW.department FROM departments WHERE id = NEW.deployed_department_id;
  ELSIF TG_OP = 'UPDATE' AND OLD.deployed_department_id IS NOT NULL THEN
    NEW.department := NULL;
  END IF;
  RETURN NEW;
END $$;


--
-- Name: org_sync_occupancy(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.org_sync_occupancy() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  ids integer[] := ARRAY[]::integer[];
BEGIN
  IF TG_OP <> 'INSERT' THEN ids := array_append(ids, OLD.plantilla_id); END IF;
  IF TG_OP <> 'DELETE' THEN ids := array_append(ids, NEW.plantilla_id); END IF;
  PERFORM id FROM plantilla_positions WHERE id = ANY(ids) ORDER BY id FOR UPDATE;
  UPDATE plantilla_positions p SET occupancy_status = CASE
    WHEN EXISTS (SELECT 1 FROM employees e WHERE e.plantilla_id = p.id) THEN 'FILLED' ELSE 'VACANT' END,
    updated_at = NOW()
    WHERE p.id = ANY(ids);
  RETURN NULL;
END $$;


--
-- Name: org_valid_pds_shape(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.org_valid_pds_shape(value jsonb) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE
    AS $$
DECLARE k text;
BEGIN
  IF value IS NULL THEN RETURN true; END IF;
  IF jsonb_typeof(value) <> 'object' THEN RETURN false; END IF;
  FOREACH k IN ARRAY ARRAY['children','education','eligibility','work_experience','learning_development','voluntary_work','references'] LOOP
    IF value ? k AND value->k <> 'null'::jsonb THEN
      IF jsonb_typeof(value->k) <> 'array' THEN RETURN false; END IF;
      IF EXISTS (SELECT 1 FROM jsonb_array_elements(value->k) v WHERE jsonb_typeof(v) <> 'object') THEN RETURN false; END IF;
    END IF;
  END LOOP;
  FOREACH k IN ARRAY ARRAY['spouse','father','mother','government_id','residential_address','permanent_address','questions'] LOOP
    IF value ? k AND value->k <> 'null'::jsonb AND jsonb_typeof(value->k) <> 'object' THEN RETURN false; END IF;
  END LOOP;
  RETURN true;
END $$;


--
-- Name: org_validate_location(integer, integer, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.org_validate_location(dept integer, div integer, sub integer) RETURNS void
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF dept IS NOT NULL AND NOT EXISTS (SELECT 1 FROM departments WHERE id = dept) THEN
    RAISE EXCEPTION 'Department does not exist' USING ERRCODE = '23503';
  END IF;
  IF div IS NOT NULL AND NOT EXISTS (SELECT 1 FROM divisions WHERE id = div AND department_id = dept) THEN
    RAISE EXCEPTION 'Division does not belong to the selected department' USING ERRCODE = '23514';
  END IF;
  IF sub IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM sub_units WHERE id = sub AND department_id = dept AND division_id IS NOT DISTINCT FROM div
  ) THEN
    RAISE EXCEPTION 'Sub unit does not belong to the selected office' USING ERRCODE = '23514';
  END IF;
END $$;


--
-- Name: org_validate_plantilla(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.org_validate_plantilla() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  PERFORM org_validate_location(NEW.plantilla_department_id, NEW.plantilla_division_id, NEW.plantilla_sub_unit_id);
  IF NOT NEW.is_active AND EXISTS (SELECT 1 FROM employees WHERE plantilla_id = NEW.id) THEN
    RAISE EXCEPTION 'Vacate the plantilla item before deactivating it' USING ERRCODE = '23514';
  END IF;
  NEW.occupancy_status := CASE WHEN EXISTS (SELECT 1 FROM employees WHERE plantilla_id = NEW.id)
    THEN 'FILLED' ELSE 'VACANT' END;
  RETURN NEW;
END $$;


--
-- Name: pds_compliance_due_at(timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pds_compliance_due_at(started timestamp with time zone) RETURNS timestamp with time zone
    LANGUAGE sql STABLE STRICT
    AS $$
  SELECT ((started AT TIME ZONE 'Asia/Manila') + days * INTERVAL '1 day')
         AT TIME ZONE 'Asia/Manila'
  FROM generate_series(1, 7) AS days
  WHERE EXTRACT(ISODOW FROM (started AT TIME ZONE 'Asia/Manila') + days * INTERVAL '1 day') < 6
  ORDER BY days OFFSET 2 LIMIT 1
$$;


--
-- Name: queue_recalc_on_dtr_update(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.queue_recalc_on_dtr_update() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    -- Only trigger if the record is new or if status/times changed
    IF TG_OP = 'INSERT' OR 
       OLD.status != NEW.status OR 
       OLD.time_in != NEW.time_in OR 
       OLD.time_out != NEW.time_out THEN
        INSERT INTO recalculation_queue (emp_id, trigger_type, trigger_details)
        VALUES (
            NEW.emp_id,
            'dtr_updated',
            'Date: ' || NEW.date || ', Status: ' || COALESCE(NEW.status, 'N/A')
        );
    END IF;
    RETURN NEW;
END;
$$;


--
-- Name: queue_recalc_on_performance_review(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.queue_recalc_on_performance_review() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    INSERT INTO recalculation_queue (emp_id, trigger_type, trigger_details)
    VALUES (
        NEW.emp_id,
        'performance_review_added',
        'Review Date: ' || NEW.review_date || ', Rating: ' || COALESCE(NEW.rating, 'N/A')
    );
    RETURN NEW;
END;
$$;


--
-- Name: queue_recalc_on_training_verified(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.queue_recalc_on_training_verified() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    -- Only trigger when status changes to 'Verified'
    IF NEW.status = 'Verified' AND (OLD.status IS NULL OR OLD.status != 'Verified') THEN
        INSERT INTO recalculation_queue (emp_id, trigger_type, trigger_details)
        VALUES (
            NEW.emp_id,
            'training_verified',
            'Training ID: ' || NEW.training_id || ', Type: ' || COALESCE(NEW.type, 'N/A')
        );
    END IF;
    RETURN NEW;
END;
$$;


--
-- Name: validate_employee_pds(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.validate_employee_pds() RETURNS trigger
    LANGUAGE plpgsql
    AS $_$
DECLARE
  v_dob   DATE;
  v_child JSONB;
  v_edu   JSONB;
  v_row   JSONB;
  v_date  DATE;
  v_from  DATE;
  v_to    DATE;
  v_hours NUMERIC;
  v_max_hours INTEGER;
BEGIN
  IF NEW.pds IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.pds ? 'date_of_birth' AND NEW.pds->>'date_of_birth' ~ '^\d{4}-\d{2}-\d{2}$' THEN
    v_dob := (NEW.pds->>'date_of_birth')::DATE;
  END IF;

  IF v_dob IS NOT NULL THEN
    -- Employment start date cannot precede date of birth.
    IF NEW.date_hired IS NOT NULL AND NEW.date_hired < v_dob THEN
      RAISE EXCEPTION 'date_hired (%) cannot precede the employee''s date_of_birth (%)', NEW.date_hired, v_dob;
    END IF;

    -- Item 23, Children: date_of_birth must be strictly after the parent's.
    IF NEW.pds ? 'children' THEN
      FOR v_child IN SELECT * FROM jsonb_array_elements(NEW.pds->'children')
      LOOP
        IF v_child ? 'date_of_birth' AND v_child->>'date_of_birth' ~ '^\d{4}-\d{2}-\d{2}$' THEN
          IF (v_child->>'date_of_birth')::DATE <= v_dob THEN
            RAISE EXCEPTION 'Child date_of_birth (%) must be after the employee''s date_of_birth (%)',
              v_child->>'date_of_birth', v_dob;
          END IF;
        END IF;
      END LOOP;
    END IF;

    -- Item 26, Educational Background: year range, grad year, and Units Earned.
    IF NEW.pds ? 'education' THEN
      FOR v_edu IN SELECT * FROM jsonb_array_elements(NEW.pds->'education')
      LOOP
        IF v_edu ? 'from_year' AND v_edu ? 'to_year'
           AND v_edu->>'from_year' ~ '^\d{4}$' AND v_edu->>'to_year' ~ '^\d{4}$'
           AND (v_edu->>'to_year')::int < (v_edu->>'from_year')::int THEN
          RAISE EXCEPTION 'Educational Background (%): "To" year (%) cannot precede "From" year (%)',
            v_edu->>'level', v_edu->>'to_year', v_edu->>'from_year';
        END IF;
        IF v_edu ? 'year_graduated' AND v_edu->>'year_graduated' ~ '^\d{4}$'
           AND (v_edu->>'year_graduated')::int < EXTRACT(YEAR FROM v_dob)::int THEN
          RAISE EXCEPTION 'Educational Background (%): year graduated (%) cannot precede employee''s birth year (%)',
            v_edu->>'level', v_edu->>'year_graduated', EXTRACT(YEAR FROM v_dob);
        END IF;
        IF v_edu ? 'units_earned' AND v_edu->>'units_earned' <> ''
           AND v_edu->>'units_earned' !~ '^\d+(\.\d+)?$' THEN
          RAISE EXCEPTION 'Educational Background (%): Units Earned (%) must be a non-negative number',
            v_edu->>'level', v_edu->>'units_earned';
        END IF;
      END LOOP;
    END IF;

    -- Item 27, Civil Service Eligibility: exam date + license validity.
    IF NEW.pds ? 'eligibility' THEN
      FOR v_row IN SELECT * FROM jsonb_array_elements(NEW.pds->'eligibility')
      LOOP
        IF v_row ? 'exam_date' AND v_row->>'exam_date' ~ '^\d{4}-\d{2}-\d{2}$'
           AND (v_row->>'exam_date')::DATE < v_dob THEN
          RAISE EXCEPTION 'Eligibility exam date (%) cannot precede the employee''s date_of_birth (%)',
            v_row->>'exam_date', v_dob;
        END IF;
        IF v_row ? 'license_validity' AND v_row->>'license_validity' ~ '^\d{4}-\d{2}-\d{2}$'
           AND (v_row->>'license_validity')::DATE < v_dob THEN
          RAISE EXCEPTION 'Eligibility license validity date (%) cannot precede the employee''s date_of_birth (%)',
            v_row->>'license_validity', v_dob;
        END IF;
        IF v_row ? 'exam_date' AND v_row ? 'license_validity'
           AND v_row->>'exam_date' ~ '^\d{4}-\d{2}-\d{2}$' AND v_row->>'license_validity' ~ '^\d{4}-\d{2}-\d{2}$'
           AND (v_row->>'license_validity')::DATE < (v_row->>'exam_date')::DATE THEN
          RAISE EXCEPTION 'Eligibility license validity date (%) cannot precede the exam date (%)',
            v_row->>'license_validity', v_row->>'exam_date';
        END IF;
      END LOOP;
    END IF;

    -- Item 28, Work Experience: BOTH from_date and to_date vs. DOB, and
    -- to_date >= from_date (fixes reversed date-range bug).
    IF NEW.pds ? 'work_experience' THEN
      FOR v_row IN SELECT * FROM jsonb_array_elements(NEW.pds->'work_experience')
      LOOP
        IF v_row ? 'from_date' AND v_row->>'from_date' ~ '^\d{4}-\d{2}-\d{2}$'
           AND (v_row->>'from_date')::DATE < v_dob THEN
          RAISE EXCEPTION 'Work Experience start date (%) cannot precede the employee''s date_of_birth (%)',
            v_row->>'from_date', v_dob;
        END IF;
        IF v_row ? 'to_date' AND v_row->>'to_date' ~ '^\d{4}-\d{2}-\d{2}$'
           AND (v_row->>'to_date')::DATE < v_dob THEN
          RAISE EXCEPTION 'Work Experience end date (%) cannot precede the employee''s date_of_birth (%)',
            v_row->>'to_date', v_dob;
        END IF;
        IF v_row ? 'from_date' AND v_row ? 'to_date'
           AND v_row->>'from_date' ~ '^\d{4}-\d{2}-\d{2}$' AND v_row->>'to_date' ~ '^\d{4}-\d{2}-\d{2}$'
           AND (v_row->>'to_date')::DATE < (v_row->>'from_date')::DATE THEN
          RAISE EXCEPTION 'Work Experience end date (%) cannot precede its start date (%)',
            v_row->>'to_date', v_row->>'from_date';
        END IF;
      END LOOP;
    END IF;

    -- Item 29, Learning & Development: dates + hours-vs-duration.
    IF NEW.pds ? 'learning_development' THEN
      FOR v_row IN SELECT * FROM jsonb_array_elements(NEW.pds->'learning_development')
      LOOP
        IF v_row ? 'from_date' AND v_row->>'from_date' ~ '^\d{4}-\d{2}-\d{2}$'
           AND (v_row->>'from_date')::DATE < v_dob THEN
          RAISE EXCEPTION 'Learning & Development start date (%) cannot precede the employee''s date_of_birth (%)',
            v_row->>'from_date', v_dob;
        END IF;
        IF v_row ? 'to_date' AND v_row->>'to_date' ~ '^\d{4}-\d{2}-\d{2}$'
           AND (v_row->>'to_date')::DATE < v_dob THEN
          RAISE EXCEPTION 'Learning & Development end date (%) cannot precede the employee''s date_of_birth (%)',
            v_row->>'to_date', v_dob;
        END IF;
        IF v_row ? 'from_date' AND v_row ? 'to_date' AND v_row ? 'num_hours'
           AND v_row->>'from_date' ~ '^\d{4}-\d{2}-\d{2}$' AND v_row->>'to_date' ~ '^\d{4}-\d{2}-\d{2}$'
           AND v_row->>'num_hours' ~ '^\d+(\.\d+)?$' THEN
          v_from := (v_row->>'from_date')::DATE;
          v_to := (v_row->>'to_date')::DATE;
          v_hours := (v_row->>'num_hours')::NUMERIC;
          IF v_to >= v_from THEN
            v_max_hours := ((v_to - v_from) + 1) * 24;
            IF v_hours <= 0 OR v_hours > v_max_hours THEN
              RAISE EXCEPTION 'invalid hours';
            END IF;
          END IF;
        END IF;
      END LOOP;
    END IF;

    -- Item 30, Voluntary Work: dates + hours-vs-duration.
    IF NEW.pds ? 'voluntary_work' THEN
      FOR v_row IN SELECT * FROM jsonb_array_elements(NEW.pds->'voluntary_work')
      LOOP
        IF v_row ? 'from_date' AND v_row->>'from_date' ~ '^\d{4}-\d{2}-\d{2}$'
           AND (v_row->>'from_date')::DATE < v_dob THEN
          RAISE EXCEPTION 'Voluntary Work start date (%) cannot precede the employee''s date_of_birth (%)',
            v_row->>'from_date', v_dob;
        END IF;
        IF v_row ? 'to_date' AND v_row->>'to_date' ~ '^\d{4}-\d{2}-\d{2}$'
           AND (v_row->>'to_date')::DATE < v_dob THEN
          RAISE EXCEPTION 'Voluntary Work end date (%) cannot precede the employee''s date_of_birth (%)',
            v_row->>'to_date', v_dob;
        END IF;
        IF v_row ? 'from_date' AND v_row ? 'to_date' AND v_row ? 'num_hours'
           AND v_row->>'from_date' ~ '^\d{4}-\d{2}-\d{2}$' AND v_row->>'to_date' ~ '^\d{4}-\d{2}-\d{2}$'
           AND v_row->>'num_hours' ~ '^\d+(\.\d+)?$' THEN
          v_from := (v_row->>'from_date')::DATE;
          v_to := (v_row->>'to_date')::DATE;
          v_hours := (v_row->>'num_hours')::NUMERIC;
          IF v_to >= v_from THEN
            v_max_hours := ((v_to - v_from) + 1) * 24;
            IF v_hours <= 0 OR v_hours > v_max_hours THEN
              RAISE EXCEPTION 'invalid hours';
            END IF;
          END IF;
        END IF;
      END LOOP;
    END IF;
  END IF;

  RETURN NEW;
END;
$_$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: administrative_case_types; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.administrative_case_types (
    id integer NOT NULL,
    name character varying(100) NOT NULL,
    created_by character varying(20),
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: administrative_case_types_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.administrative_case_types_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: administrative_case_types_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.administrative_case_types_id_seq OWNED BY public.administrative_case_types.id;


--
-- Name: administrative_cases; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.administrative_cases (
    id integer NOT NULL,
    case_number character varying(50) NOT NULL,
    emp_id character varying(20) NOT NULL,
    case_type character varying(100) NOT NULL,
    severity character varying(20) DEFAULT 'Minor'::character varying NOT NULL,
    filed_date date NOT NULL,
    filed_by character varying(20),
    description text,
    status character varying(30) DEFAULT 'Under Investigation'::character varying NOT NULL,
    resolution text,
    resolution_date date,
    resolved_by character varying(20),
    penalty text,
    documents jsonb DEFAULT '[]'::jsonb,
    is_confidential boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    case_type_id integer,
    archived_at timestamp with time zone,
    archived_by character varying(50),
    CONSTRAINT administrative_cases_severity_check CHECK (((severity)::text = ANY (ARRAY[('Minor'::character varying)::text, ('Moderate'::character varying)::text, ('Serious'::character varying)::text, ('Grave'::character varying)::text]))),
    CONSTRAINT administrative_cases_status_check CHECK (((status)::text = ANY (ARRAY[('Under Investigation'::character varying)::text, ('Hearing Scheduled'::character varying)::text, ('Hearing Completed'::character varying)::text, ('Resolved'::character varying)::text, ('Closed'::character varying)::text, ('Dismissed'::character varying)::text])))
);


--
-- Name: administrative_cases_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.administrative_cases_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: administrative_cases_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.administrative_cases_id_seq OWNED BY public.administrative_cases.id;


--
-- Name: announcement_reads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.announcement_reads (
    id integer NOT NULL,
    announcement_id integer NOT NULL,
    emp_id character varying(20) NOT NULL,
    read_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: announcement_reads_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.announcement_reads_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: announcement_reads_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.announcement_reads_id_seq OWNED BY public.announcement_reads.id;


--
-- Name: announcements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.announcements (
    id integer NOT NULL,
    announcement_id character varying(20) NOT NULL,
    title character varying(200) NOT NULL,
    content text NOT NULL,
    announcement_type character varying(50) NOT NULL,
    priority character varying(20) DEFAULT 'Normal'::character varying NOT NULL,
    effective_date date,
    expiry_date date,
    target_audience character varying(50) DEFAULT 'All Employees'::character varying NOT NULL,
    department character varying(100),
    attachments jsonb,
    is_published boolean DEFAULT false NOT NULL,
    published_date timestamp with time zone,
    created_by character varying(20),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    archived_at timestamp with time zone,
    archived_by character varying(50),
    archived_attachments jsonb DEFAULT '[]'::jsonb NOT NULL,
    CONSTRAINT announcements_announcement_type_check CHECK (((announcement_type)::text = ANY (ARRAY[('Announcement'::character varying)::text, ('Memorandum'::character varying)::text, ('Circular'::character varying)::text, ('Order'::character varying)::text]))),
    CONSTRAINT announcements_priority_check CHECK (((priority)::text = ANY (ARRAY[('Low'::character varying)::text, ('Normal'::character varying)::text, ('High'::character varying)::text, ('Urgent'::character varying)::text])))
);


--
-- Name: announcements_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.announcements_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: announcements_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.announcements_id_seq OWNED BY public.announcements.id;


--
-- Name: attendance; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attendance (
    id integer NOT NULL,
    log_id character varying(20) NOT NULL,
    emp_id character varying(20),
    date date NOT NULL,
    time_in character varying(10),
    time_out character varying(10),
    status character varying(20),
    source character varying(50) DEFAULT 'ZKTeco Biometrics'::character varying,
    created_at timestamp with time zone DEFAULT now(),
    archived_at timestamp with time zone,
    archived_by character varying(20),
    remarks text,
    is_simulated boolean DEFAULT false NOT NULL,
    simulation_minutes numeric
);


--
-- Name: attendance_flags; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attendance_flags (
    flag_id integer NOT NULL,
    emp_id character varying(20),
    flag_month date NOT NULL,
    flag_type character varying(50) NOT NULL,
    flag_reason text NOT NULL,
    late_count integer,
    absence_count integer,
    schedule_variance_hours numeric(4,2),
    reviewed_by character varying(20),
    reviewed_at timestamp with time zone,
    review_status character varying(20) DEFAULT 'Pending'::character varying,
    notes text,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: attendance_flags_flag_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.attendance_flags_flag_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: attendance_flags_flag_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.attendance_flags_flag_id_seq OWNED BY public.attendance_flags.flag_id;


--
-- Name: attendance_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.attendance_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: attendance_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.attendance_id_seq OWNED BY public.attendance.id;


--
-- Name: attendance_simulation_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attendance_simulation_sessions (
    id bigint NOT NULL,
    emp_id character varying(20) NOT NULL,
    mode text NOT NULL,
    effective_time_in timestamp with time zone NOT NULL,
    effective_time_out timestamp with time zone,
    actual_time_in timestamp with time zone NOT NULL,
    actual_time_out timestamp with time zone,
    is_simulated boolean DEFAULT true NOT NULL,
    duration_minutes numeric GENERATED ALWAYS AS ((EXTRACT(epoch FROM (effective_time_out - effective_time_in)) / (60)::numeric)) STORED,
    archived_at timestamp with time zone,
    archived_by character varying(20),
    affects_attendance boolean DEFAULT false NOT NULL,
    CONSTRAINT attendance_simulation_sessions_check CHECK (((effective_time_out IS NULL) OR (effective_time_out >= effective_time_in))),
    CONSTRAINT attendance_simulation_sessions_check1 CHECK (((effective_time_out IS NULL) = (actual_time_out IS NULL))),
    CONSTRAINT attendance_simulation_sessions_is_simulated_check CHECK (is_simulated),
    CONSTRAINT attendance_simulation_sessions_mode_check CHECK ((mode = ANY (ARRAY['regular'::text, 'wfh'::text])))
);


--
-- Name: attendance_simulation_sessions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.attendance_simulation_sessions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: attendance_simulation_sessions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.attendance_simulation_sessions_id_seq OWNED BY public.attendance_simulation_sessions.id;


--
-- Name: attendance_statuses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attendance_statuses (
    id integer NOT NULL,
    name character varying(20) NOT NULL,
    description text,
    is_system boolean DEFAULT false NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_by character varying(20),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    code character varying(40),
    sort_order integer DEFAULT 0 NOT NULL
);


--
-- Name: attendance_statuses_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.attendance_statuses_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: attendance_statuses_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.attendance_statuses_id_seq OWNED BY public.attendance_statuses.id;


--
-- Name: audit_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_logs (
    id integer NOT NULL,
    log_id character varying(20) NOT NULL,
    emp_id character varying(20),
    action character varying(100) NOT NULL,
    target character varying(100),
    "timestamp" timestamp with time zone,
    ip character varying(45),
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: audit_logs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.audit_logs_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: audit_logs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.audit_logs_id_seq OWNED BY public.audit_logs.id;


--
-- Name: audit_trail; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_trail (
    id integer NOT NULL,
    emp_id character varying(20),
    action character varying(100) NOT NULL,
    entity_type character varying(50),
    entity_id character varying(50),
    old_value jsonb,
    new_value jsonb,
    details jsonb,
    performed_by character varying(20),
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: audit_trail_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.audit_trail_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: audit_trail_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.audit_trail_id_seq OWNED BY public.audit_trail.id;


--
-- Name: biometric_punches; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.biometric_punches (
    id integer CONSTRAINT biometric_punches_id_not_null1 NOT NULL,
    device_sn character varying(50) CONSTRAINT biometric_punches_device_sn_not_null1 NOT NULL,
    device_name character varying(100),
    workno character varying(50) CONSTRAINT biometric_punches_workno_not_null1 NOT NULL,
    emp_id character varying(20),
    check_time_utc timestamp with time zone CONSTRAINT biometric_punches_check_time_utc_not_null1 NOT NULL,
    punch_date date CONSTRAINT biometric_punches_punch_date_not_null1 NOT NULL,
    check_type character varying(20),
    verify_mode character varying(20),
    source character varying(30) DEFAULT 'crosschex'::character varying CONSTRAINT biometric_punches_source_not_null1 NOT NULL,
    raw_payload jsonb,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: biometric_punches_raw; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.biometric_punches_raw (
    id integer CONSTRAINT biometric_punches_id_not_null NOT NULL,
    device_sn character varying(50) CONSTRAINT biometric_punches_device_sn_not_null NOT NULL,
    device_name character varying(100),
    workno character varying(50) CONSTRAINT biometric_punches_workno_not_null NOT NULL,
    emp_id character varying(20),
    check_time_utc timestamp with time zone CONSTRAINT biometric_punches_check_time_utc_not_null NOT NULL,
    punch_date date CONSTRAINT biometric_punches_punch_date_not_null NOT NULL,
    check_type character varying(20) DEFAULT ''::character varying NOT NULL,
    verify_mode character varying(20),
    source character varying(30) DEFAULT 'crosschex'::character varying CONSTRAINT biometric_punches_source_not_null NOT NULL,
    raw_payload jsonb,
    created_at timestamp with time zone DEFAULT now(),
    vendor_record_id character varying(80),
    error_code character varying(40),
    matched_at timestamp with time zone
);


--
-- Name: biometric_punches_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.biometric_punches_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: biometric_punches_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.biometric_punches_id_seq OWNED BY public.biometric_punches_raw.id;


--
-- Name: biometric_punches_id_seq1; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.biometric_punches_id_seq1
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: biometric_punches_id_seq1; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.biometric_punches_id_seq1 OWNED BY public.biometric_punches.id;


--
-- Name: compliance_review_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.compliance_review_requests (
    id bigint NOT NULL,
    kind text NOT NULL,
    emp_id text NOT NULL,
    filed_by text NOT NULL,
    payload jsonb NOT NULL,
    eligibility_snapshot jsonb,
    status text DEFAULT 'Pending'::text NOT NULL,
    reviewed_by text,
    review_remarks text,
    reviewed_at timestamp with time zone,
    result_id bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    internal_report_id bigint,
    CONSTRAINT compliance_review_requests_kind_check CHECK ((kind = ANY (ARRAY['case'::text, 'license'::text]))),
    CONSTRAINT compliance_review_requests_status_check CHECK ((status = ANY (ARRAY['Pending'::text, 'Approved'::text, 'Rejected'::text])))
);


--
-- Name: compliance_review_requests_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.compliance_review_requests_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: compliance_review_requests_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.compliance_review_requests_id_seq OWNED BY public.compliance_review_requests.id;


--
-- Name: credential_uploads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.credential_uploads (
    upload_id integer NOT NULL,
    emp_id character varying(20),
    training_id character varying(20),
    credential_type character varying(50) NOT NULL,
    file_path character varying(500) NOT NULL,
    filename character varying(255) NOT NULL,
    file_size integer NOT NULL,
    mime_type character varying(100) NOT NULL,
    upload_date timestamp with time zone DEFAULT now(),
    verification_status character varying(20) DEFAULT 'Pending'::character varying,
    verified_by character varying(20),
    verified_at timestamp with time zone,
    rejection_reason text,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: credential_uploads_upload_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.credential_uploads_upload_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: credential_uploads_upload_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.credential_uploads_upload_id_seq OWNED BY public.credential_uploads.upload_id;


--
-- Name: crosschex_webhook_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.crosschex_webhook_log (
    id integer NOT NULL,
    headers jsonb,
    body jsonb,
    accepted boolean,
    reject_reason character varying(200),
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: crosschex_webhook_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.crosschex_webhook_log_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: crosschex_webhook_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.crosschex_webhook_log_id_seq OWNED BY public.crosschex_webhook_log.id;


--
-- Name: cto_balances; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cto_balances (
    id integer NOT NULL,
    emp_id character varying(20) NOT NULL,
    balance_hours numeric(6,2) DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: cto_balances_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.cto_balances_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: cto_balances_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.cto_balances_id_seq OWNED BY public.cto_balances.id;


--
-- Name: cto_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cto_requests (
    id integer NOT NULL,
    cto_id character varying(20) NOT NULL,
    emp_id character varying(20) NOT NULL,
    overtime_reference character varying(50),
    hours_earned numeric(5,2),
    hours_to_use numeric(5,2),
    request_type character varying(10) NOT NULL,
    request_date date NOT NULL,
    reason text,
    status character varying(20) DEFAULT 'Pending'::character varying NOT NULL,
    approved_by character varying(20),
    approved_date date,
    remarks text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT cto_requests_request_type_check CHECK (((request_type)::text = ANY (ARRAY[('Earn'::character varying)::text, ('Use'::character varying)::text]))),
    CONSTRAINT cto_requests_status_check CHECK (((status)::text = ANY (ARRAY[('Pending'::character varying)::text, ('Approved'::character varying)::text, ('Rejected'::character varying)::text])))
);


--
-- Name: cto_requests_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.cto_requests_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: cto_requests_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.cto_requests_id_seq OWNED BY public.cto_requests.id;


--
-- Name: deduction_types; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.deduction_types (
    id integer NOT NULL,
    deduction_code character varying(20) NOT NULL,
    name character varying(100) NOT NULL,
    description text,
    calculation_method character varying(20) NOT NULL,
    rate numeric(10,4),
    fixed_amount numeric(12,2),
    formula text,
    applies_to character varying(20) DEFAULT 'ALL'::character varying,
    is_mandatory boolean DEFAULT false,
    is_active boolean DEFAULT true,
    effective_from date,
    effective_to date,
    created_by character varying(20),
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    category character varying(20) DEFAULT 'OTHER'::character varying NOT NULL,
    lender character varying(80),
    max_amount numeric(14,2),
    max_note character varying(200),
    frequency character varying(12) DEFAULT 'PER_PERIOD'::character varying NOT NULL,
    CONSTRAINT chk_deduction_types_category CHECK (((category)::text = ANY ((ARRAY['STATUTORY'::character varying, 'LOAN'::character varying, 'DUES'::character varying, 'OTHER'::character varying])::text[]))),
    CONSTRAINT chk_deduction_types_frequency CHECK (((frequency)::text = ANY ((ARRAY['PER_PERIOD'::character varying, 'MONTHLY'::character varying, 'ONE_TIME'::character varying])::text[])))
);


--
-- Name: deduction_types_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.deduction_types_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: deduction_types_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.deduction_types_id_seq OWNED BY public.deduction_types.id;


--
-- Name: departments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.departments (
    id integer NOT NULL,
    code character varying(10) NOT NULL,
    name character varying(100) NOT NULL,
    description text,
    is_active boolean DEFAULT true,
    created_at timestamp without time zone DEFAULT now(),
    updated_at timestamp without time zone DEFAULT now(),
    archived_at timestamp with time zone,
    archived_by character varying(20)
);


--
-- Name: departments_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.departments_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: departments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.departments_id_seq OWNED BY public.departments.id;


--
-- Name: divisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.divisions (
    id integer NOT NULL,
    department_id integer NOT NULL,
    name character varying(160) NOT NULL,
    code character varying(40),
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    archived_at timestamp with time zone,
    archived_by character varying(20)
);


--
-- Name: divisions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.divisions_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: divisions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.divisions_id_seq OWNED BY public.divisions.id;


--
-- Name: document_access_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.document_access_log (
    id integer NOT NULL,
    document_id integer,
    accessed_by character varying(20),
    action character varying(20) NOT NULL,
    ip_address character varying(45),
    "timestamp" timestamp with time zone DEFAULT now()
);


--
-- Name: document_access_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.document_access_log_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: document_access_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.document_access_log_id_seq OWNED BY public.document_access_log.id;


--
-- Name: document_subfolders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.document_subfolders (
    slot smallint NOT NULL,
    name character varying(100) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT document_subfolders_name_check CHECK ((btrim((name)::text) <> ''::text)),
    CONSTRAINT document_subfolders_slot_check CHECK ((slot >= 1))
);


--
-- Name: domain_outbox; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.domain_outbox (
    id bigint NOT NULL,
    event_id uuid NOT NULL,
    event_type character varying(150) NOT NULL,
    event_version smallint DEFAULT 1 NOT NULL,
    aggregate_type character varying(100) NOT NULL,
    aggregate_id character varying(100) NOT NULL,
    payload jsonb NOT NULL,
    occurred_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    published_at timestamp with time zone,
    delivery_attempts integer DEFAULT 0 NOT NULL,
    available_at timestamp with time zone DEFAULT now() NOT NULL,
    locked_until timestamp with time zone,
    lock_token uuid,
    last_error text,
    CONSTRAINT domain_outbox_delivery_attempts_check CHECK ((delivery_attempts >= 0)),
    CONSTRAINT domain_outbox_event_version_check CHECK ((event_version > 0))
);


--
-- Name: domain_outbox_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.domain_outbox_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: domain_outbox_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.domain_outbox_id_seq OWNED BY public.domain_outbox.id;


--
-- Name: dtr_corrections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dtr_corrections (
    id integer NOT NULL,
    correction_id character varying(20) NOT NULL,
    emp_id character varying(20) NOT NULL,
    attendance_id integer NOT NULL,
    correction_date date NOT NULL,
    field_to_correct character varying(50) NOT NULL,
    current_value character varying(100),
    corrected_value character varying(100) NOT NULL,
    reason text NOT NULL,
    supporting_document character varying(500),
    status character varying(20) DEFAULT 'Pending'::character varying NOT NULL,
    approved_by character varying(20),
    approved_date date,
    remarks text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    archived_at timestamp with time zone,
    archived_by character varying(20),
    filed_by character varying(20),
    filed_by_role character varying(40),
    approved_value character varying(100),
    review_remarks text,
    CONSTRAINT dtr_corrections_status_check CHECK (((status)::text = ANY (ARRAY[('Pending'::character varying)::text, ('Approved'::character varying)::text, ('Rejected'::character varying)::text])))
);


--
-- Name: dtr_corrections_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.dtr_corrections_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: dtr_corrections_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.dtr_corrections_id_seq OWNED BY public.dtr_corrections.id;


--
-- Name: earning_types; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.earning_types (
    id integer NOT NULL,
    earning_code character varying(30) NOT NULL,
    name character varying(100) NOT NULL,
    description text,
    calculation_method character varying(20) NOT NULL,
    rate numeric(10,4),
    fixed_amount numeric(12,2),
    applies_to character varying(20) DEFAULT 'ALL'::character varying,
    is_taxable boolean DEFAULT true,
    is_active boolean DEFAULT true,
    effective_from date,
    effective_to date,
    created_by character varying(20),
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT earning_types_calculation_method_check CHECK (((calculation_method)::text = ANY (ARRAY[('FIXED'::character varying)::text, ('PERCENTAGE_BASIC'::character varying)::text, ('PERCENTAGE_GROSS'::character varying)::text])))
);


--
-- Name: earning_types_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.earning_types_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: earning_types_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.earning_types_id_seq OWNED BY public.earning_types.id;


--
-- Name: email_verification_tokens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_verification_tokens (
    emp_id character varying(20) NOT NULL,
    token text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    used boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: employee_compliance_deadlines; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employee_compliance_deadlines (
    emp_id character varying(20) NOT NULL,
    source character varying(20) NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    due_at timestamp with time zone NOT NULL,
    CONSTRAINT employee_compliance_deadlines_check CHECK ((due_at > started_at)),
    CONSTRAINT employee_compliance_deadlines_source_check CHECK (((source)::text = ANY ((ARRAY['manual'::character varying, 'csv_import'::character varying, 'pds_xlsx_import'::character varying, 'legacy'::character varying])::text[])))
);


--
-- Name: employee_deductions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employee_deductions (
    id integer NOT NULL,
    emp_id character varying(20),
    deduction_type_id integer,
    custom_amount numeric(12,2),
    start_date date NOT NULL,
    end_date date,
    is_recurring boolean DEFAULT true,
    status character varying(20) DEFAULT 'Active'::character varying,
    notes text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    principal_amount numeric(14,2)
);


--
-- Name: employee_deductions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.employee_deductions_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: employee_deductions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.employee_deductions_id_seq OWNED BY public.employee_deductions.id;


--
-- Name: employee_document_folders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employee_document_folders (
    emp_id character varying(20) NOT NULL,
    slot smallint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: employee_documents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employee_documents (
    id integer NOT NULL,
    emp_id character varying(20),
    document_type character varying(50) NOT NULL,
    title character varying(255) NOT NULL,
    description text,
    filename character varying(255) NOT NULL,
    file_path character varying(500) NOT NULL,
    file_size integer,
    mime_type character varying(100),
    uploaded_by character varying(20),
    upload_date timestamp with time zone DEFAULT now(),
    is_confidential boolean DEFAULT true,
    version integer DEFAULT 1,
    replaced_by integer,
    created_at timestamp with time zone DEFAULT now(),
    subfolder_slot smallint,
    updated_at timestamp with time zone DEFAULT now(),
    archived_at timestamp with time zone,
    archived_by character varying(20),
    archive_reason character varying(255),
    pds_entry_key character varying(64)
);


--
-- Name: employee_documents_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.employee_documents_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: employee_documents_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.employee_documents_id_seq OWNED BY public.employee_documents.id;


--
-- Name: employee_earnings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employee_earnings (
    id integer NOT NULL,
    emp_id character varying(20),
    earning_type_id integer,
    custom_amount numeric(12,2),
    start_date date NOT NULL,
    end_date date,
    is_recurring boolean DEFAULT true,
    status character varying(20) DEFAULT 'Active'::character varying,
    notes text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: employee_earnings_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.employee_earnings_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: employee_earnings_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.employee_earnings_id_seq OWNED BY public.employee_earnings.id;


--
-- Name: employee_licenses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employee_licenses (
    id integer NOT NULL,
    emp_id character varying(20) NOT NULL,
    license_type character varying(100) NOT NULL,
    license_number character varying(100),
    issuing_authority character varying(200),
    issue_date date,
    expiration_date date,
    status character varying(20) DEFAULT 'Active'::character varying NOT NULL,
    document_path character varying(500),
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    pds_eligibility_id character varying(80),
    archived_at timestamp with time zone,
    archived_by character varying(50),
    CONSTRAINT employee_licenses_status_check CHECK (((status)::text = ANY (ARRAY[('Active'::character varying)::text, ('Expired'::character varying)::text, ('Suspended'::character varying)::text, ('Revoked'::character varying)::text])))
);


--
-- Name: employee_licenses_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.employee_licenses_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: employee_licenses_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.employee_licenses_id_seq OWNED BY public.employee_licenses.id;


--
-- Name: employee_shifts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employee_shifts (
    id integer NOT NULL,
    emp_id character varying(20) NOT NULL,
    shift_id integer NOT NULL,
    effective_date date NOT NULL,
    end_date date,
    assigned_by character varying(20),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    archived_at timestamp with time zone,
    archived_by character varying(20),
    CONSTRAINT chk_shift_dates CHECK (((end_date IS NULL) OR (end_date >= effective_date)))
);


--
-- Name: employee_shifts_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.employee_shifts_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: employee_shifts_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.employee_shifts_id_seq OWNED BY public.employee_shifts.id;


--
-- Name: employees; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employees (
    id integer NOT NULL,
    emp_id character varying(20) NOT NULL,
    biometric_id integer,
    first_name character varying(100) NOT NULL,
    last_name character varying(100) NOT NULL,
    email character varying(255),
    department character varying(100),
    "position" character varying(150),
    status character varying(20) DEFAULT 'Active'::character varying,
    date_hired date,
    salary numeric(12,2),
    pds jsonb,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    employee_type character varying(20) DEFAULT 'Permanent'::character varying,
    credential_score numeric(5,2) DEFAULT 0,
    performance_score numeric(5,2) DEFAULT 0,
    attendance_score numeric(5,2) DEFAULT 0,
    promotion_points numeric(5,2) DEFAULT 0,
    last_calculated timestamp with time zone,
    position_id integer,
    step integer DEFAULT 1,
    salary_grade_id integer,
    plantilla_id integer,
    official_department_id integer,
    official_division_id integer,
    deployed_department_id integer,
    deployed_division_id integer,
    deployed_sub_unit_id integer,
    is_detached_deployment boolean GENERATED ALWAYS AS (((plantilla_id IS NOT NULL) AND (official_department_id IS NOT NULL) AND (deployed_department_id IS NOT NULL) AND ((official_department_id <> deployed_department_id) OR (official_division_id IS DISTINCT FROM deployed_division_id)))) STORED,
    CONSTRAINT chk_pds_agency_employee_no CHECK (((pds IS NULL) OR (NOT (pds ? 'agency_employee_no'::text)) OR ((pds ->> 'agency_employee_no'::text) = ''::text) OR ((pds ->> 'agency_employee_no'::text) ~ '^[A-Za-z0-9-]{4,20}$'::text))),
    CONSTRAINT chk_pds_citizenship CHECK (((pds IS NULL) OR (NOT (pds ? 'citizenship'::text)) OR ((pds ->> 'citizenship'::text) = ''::text) OR ((pds ->> 'citizenship'::text) = ANY (ARRAY['Filipino'::text, 'Dual Citizenship'::text, 'Other'::text])))),
    CONSTRAINT chk_pds_father_name_extension CHECK (((pds IS NULL) OR ((pds #> '{father,name_extension}'::text[]) IS NULL) OR (((pds -> 'father'::text) ->> 'name_extension'::text) = ''::text) OR (((pds -> 'father'::text) ->> 'name_extension'::text) = ANY (ARRAY['Jr.'::text, 'Sr.'::text, 'I'::text, 'II'::text, 'III'::text, 'IV'::text, 'Other'::text])))),
    CONSTRAINT chk_pds_gsis CHECK (((pds IS NULL) OR (NOT (pds ? 'gsis_no'::text)) OR ((pds ->> 'gsis_no'::text) = ''::text) OR ((pds ->> 'gsis_no'::text) ~ '^\d{10}$'::text))),
    CONSTRAINT chk_pds_height_cm CHECK (((pds IS NULL) OR (NOT (pds ? 'height_cm'::text)) OR ((pds ->> 'height_cm'::text) = ''::text) OR (((pds ->> 'height_cm'::text) ~ '^\d+(\.\d+)?$'::text) AND ((((pds ->> 'height_cm'::text))::numeric >= (50)::numeric) AND (((pds ->> 'height_cm'::text))::numeric <= (250)::numeric))))),
    CONSTRAINT chk_pds_mobile CHECK (((pds IS NULL) OR (NOT (pds ? 'mobile_no'::text)) OR ((pds ->> 'mobile_no'::text) = ''::text) OR ((pds ->> 'mobile_no'::text) ~ '^\+[1-9]\d{6,14}$'::text))),
    CONSTRAINT chk_pds_mother_name_extension CHECK (((pds IS NULL) OR ((pds #> '{mother,name_extension}'::text[]) IS NULL) OR (((pds -> 'mother'::text) ->> 'name_extension'::text) = ''::text) OR (((pds -> 'mother'::text) ->> 'name_extension'::text) = ANY (ARRAY['Jr.'::text, 'Sr.'::text, 'I'::text, 'II'::text, 'III'::text, 'IV'::text, 'Other'::text])))),
    CONSTRAINT chk_pds_name_extension CHECK (((pds IS NULL) OR (NOT (pds ? 'name_extension'::text)) OR ((pds ->> 'name_extension'::text) = ''::text) OR ((pds ->> 'name_extension'::text) = ANY (ARRAY['Jr.'::text, 'Sr.'::text, 'I'::text, 'II'::text, 'III'::text, 'IV'::text, 'Other'::text])))),
    CONSTRAINT chk_pds_pagibig CHECK (((pds IS NULL) OR (NOT (pds ? 'pagibig_id'::text)) OR ((pds ->> 'pagibig_id'::text) = ''::text) OR ((pds ->> 'pagibig_id'::text) ~ '^\d{4}-\d{4}-\d{4}$'::text))),
    CONSTRAINT chk_pds_philhealth CHECK (((pds IS NULL) OR (NOT (pds ? 'philhealth_no'::text)) OR ((pds ->> 'philhealth_no'::text) = ''::text) OR ((pds ->> 'philhealth_no'::text) ~ '^\d{2}-\d{9}-\d{1}$'::text))),
    CONSTRAINT chk_pds_spouse_name_extension CHECK (((pds IS NULL) OR ((pds #> '{spouse,name_extension}'::text[]) IS NULL) OR (((pds -> 'spouse'::text) ->> 'name_extension'::text) = ''::text) OR (((pds -> 'spouse'::text) ->> 'name_extension'::text) = ANY (ARRAY['Jr.'::text, 'Sr.'::text, 'I'::text, 'II'::text, 'III'::text, 'IV'::text, 'Other'::text])))),
    CONSTRAINT chk_pds_sss CHECK (((pds IS NULL) OR (NOT (pds ? 'sss_no'::text)) OR ((pds ->> 'sss_no'::text) = ''::text) OR ((pds ->> 'sss_no'::text) ~ '^\d{2}-\d{7}-\d{1}$'::text))),
    CONSTRAINT chk_pds_structure CHECK (public.org_valid_pds_shape(pds)),
    CONSTRAINT chk_pds_tin CHECK (((pds IS NULL) OR (NOT (pds ? 'tin_no'::text)) OR ((pds ->> 'tin_no'::text) = ''::text) OR ((pds ->> 'tin_no'::text) ~ '^(\d{9,12}|\d{3}-\d{3}-\d{3}(-\d{4})?)$'::text))),
    CONSTRAINT employees_step_check CHECK (((step >= 1) AND (step <= 8)))
);


--
-- Name: employees_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.employees_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: employees_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.employees_id_seq OWNED BY public.employees.id;


--
-- Name: employment_actions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employment_actions (
    id bigint NOT NULL,
    emp_id character varying(20) NOT NULL,
    action_type character varying(20) NOT NULL,
    status character varying(20) DEFAULT 'SCHEDULED'::character varying NOT NULL,
    effective_date date NOT NULL,
    apply_on date NOT NULL,
    reason text NOT NULL,
    target_plantilla_id integer,
    target_step integer,
    old_value jsonb NOT NULL,
    new_value jsonb,
    checklist jsonb DEFAULT '{}'::jsonb NOT NULL,
    processing_error text,
    created_by character varying(20),
    completed_at timestamp with time zone,
    cancelled_at timestamp with time zone,
    cancelled_by character varying(20),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT employment_actions_action_type_check CHECK (((action_type)::text = ANY (ARRAY[('OFFBOARDING'::character varying)::text, ('PROMOTION'::character varying)::text]))),
    CONSTRAINT employment_actions_check CHECK ((((action_type)::text <> 'PROMOTION'::text) OR (target_plantilla_id IS NOT NULL))),
    CONSTRAINT employment_actions_check1 CHECK ((((action_type)::text <> 'OFFBOARDING'::text) OR (target_plantilla_id IS NULL))),
    CONSTRAINT employment_actions_status_check CHECK (((status)::text = ANY (ARRAY[('SCHEDULED'::character varying)::text, ('COMPLETED'::character varying)::text, ('CANCELLED'::character varying)::text, ('FAILED'::character varying)::text]))),
    CONSTRAINT employment_actions_target_step_check CHECK (((target_step >= 1) AND (target_step <= 8)))
);


--
-- Name: employment_actions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.employment_actions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: employment_actions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.employment_actions_id_seq OWNED BY public.employment_actions.id;


--
-- Name: employment_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employment_history (
    id integer NOT NULL,
    emp_id character varying(20) NOT NULL,
    change_type character varying(50) NOT NULL,
    old_value jsonb,
    new_value jsonb NOT NULL,
    effective_date date DEFAULT CURRENT_DATE NOT NULL,
    notes text,
    recorded_by character varying(20),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT employment_history_change_type_check CHECK (((change_type)::text = ANY (ARRAY[('HIRED'::character varying)::text, ('POSITION_CHANGE'::character varying)::text, ('SALARY_CHANGE'::character varying)::text, ('STEP_INCREMENT'::character varying)::text, ('STATUS_CHANGE'::character varying)::text, ('EMPLOYMENT_TYPE_CHANGE'::character varying)::text, ('DEPARTMENT_CHANGE'::character varying)::text, ('NOTE'::character varying)::text])))
);


--
-- Name: employment_history_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.employment_history_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: employment_history_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.employment_history_id_seq OWNED BY public.employment_history.id;


--
-- Name: employment_types; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employment_types (
    id integer NOT NULL,
    code character varying(40) NOT NULL,
    name character varying(100) NOT NULL,
    description text,
    sort_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: employment_types_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.employment_types_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: employment_types_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.employment_types_id_seq OWNED BY public.employment_types.id;


--
-- Name: external_leave_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.external_leave_records (
    id integer NOT NULL,
    external_id character varying(50) NOT NULL,
    emp_id character varying(20) NOT NULL,
    leave_type character varying(50) DEFAULT 'Leave'::character varying NOT NULL,
    start_date date NOT NULL,
    end_date date NOT NULL,
    days_with_pay numeric(4,1) DEFAULT 0 NOT NULL,
    days_without_pay numeric(4,1) DEFAULT 0 NOT NULL,
    status character varying(20) DEFAULT 'Approved'::character varying NOT NULL,
    source character varying(20) DEFAULT 'HRDD'::character varying NOT NULL,
    synced_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_external_leave_dates CHECK ((end_date >= start_date)),
    CONSTRAINT external_leave_records_status_check CHECK (((status)::text = ANY (ARRAY[('Approved'::character varying)::text, ('Rejected'::character varying)::text, ('Cancelled'::character varying)::text])))
);


--
-- Name: external_leave_records_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.external_leave_records_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: external_leave_records_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.external_leave_records_id_seq OWNED BY public.external_leave_records.id;


--
-- Name: holidays; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.holidays (
    id integer NOT NULL,
    holiday_date date NOT NULL,
    holiday_name character varying(200) NOT NULL,
    holiday_type character varying(50) DEFAULT 'Regular Holiday'::character varying NOT NULL,
    is_nationwide boolean DEFAULT true NOT NULL,
    description text,
    created_by character varying(20),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    archived_at timestamp with time zone,
    archived_by character varying(20),
    calendar_key character varying(60),
    is_auto_generated boolean DEFAULT false NOT NULL,
    CONSTRAINT holidays_holiday_type_check CHECK (((holiday_type)::text = ANY (ARRAY[('Regular Holiday'::character varying)::text, ('Special Non-Working Holiday'::character varying)::text, ('Special Working Holiday'::character varying)::text, ('Local Holiday'::character varying)::text])))
);


--
-- Name: holidays_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.holidays_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: holidays_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.holidays_id_seq OWNED BY public.holidays.id;


--
-- Name: hris_live_refresh_identity; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hris_live_refresh_identity (
    singleton boolean DEFAULT true NOT NULL,
    instance_id uuid DEFAULT gen_random_uuid() NOT NULL,
    CONSTRAINT hris_live_refresh_identity_singleton_check CHECK (singleton)
);


--
-- Name: integration_sync_state; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.integration_sync_state (
    integration character varying(30) NOT NULL,
    last_poll_at timestamp with time zone,
    last_poll_status character varying(20),
    last_poll_count integer DEFAULT 0,
    last_webhook_at timestamp with time zone,
    poll_watermark timestamp with time zone,
    token_cached_until timestamp with time zone,
    last_error text,
    consecutive_failures integer DEFAULT 0,
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: internal_reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.internal_reports (
    id bigint NOT NULL,
    filed_by text NOT NULL,
    subject_emp_ids text[] DEFAULT '{}'::text[] NOT NULL,
    title text NOT NULL,
    description text NOT NULL,
    status text DEFAULT 'Pending'::text NOT NULL,
    review_remarks text,
    reviewed_by text,
    reviewed_at timestamp with time zone,
    review_request_id bigint,
    case_id bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    filed_subject_emp_ids text[],
    CONSTRAINT internal_reports_status_check CHECK ((status = ANY (ARRAY['Pending'::text, 'Awaiting HR Approval'::text, 'Case Opened'::text, 'Closed'::text])))
);


--
-- Name: internal_reports_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.internal_reports_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: internal_reports_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.internal_reports_id_seq OWNED BY public.internal_reports.id;


--
-- Name: issuing_authorities; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.issuing_authorities (
    id integer NOT NULL,
    name character varying(160) NOT NULL,
    abbreviation character varying(40),
    description text,
    sort_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: issuing_authorities_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.issuing_authorities_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: issuing_authorities_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.issuing_authorities_id_seq OWNED BY public.issuing_authorities.id;


--
-- Name: leave_balances; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.leave_balances (
    id integer NOT NULL,
    emp_id character varying(20),
    vacation_leave numeric(5,1) DEFAULT 0,
    sick_leave numeric(5,1) DEFAULT 0,
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: leave_balances_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.leave_balances_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: leave_balances_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.leave_balances_id_seq OWNED BY public.leave_balances.id;


--
-- Name: leave_credit_ledger; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.leave_credit_ledger (
    id integer NOT NULL,
    emp_id character varying(20) NOT NULL,
    leave_request_id integer,
    credit_type character varying(2) NOT NULL,
    change_days numeric(8,3) NOT NULL,
    balance_before numeric(8,3) NOT NULL,
    balance_after numeric(8,3) NOT NULL,
    reason character varying(40) NOT NULL,
    performed_by character varying(20),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT leave_credit_ledger_credit_type_check CHECK (((credit_type)::text = ANY ((ARRAY['VL'::character varying, 'SL'::character varying])::text[])))
);


--
-- Name: leave_credit_ledger_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.leave_credit_ledger_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: leave_credit_ledger_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.leave_credit_ledger_id_seq OWNED BY public.leave_credit_ledger.id;


--
-- Name: leave_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.leave_requests (
    id integer NOT NULL,
    leave_id character varying(20) NOT NULL,
    emp_id character varying(20),
    office_department character varying(100),
    position_at_filing character varying(150),
    salary_at_filing numeric(12,2),
    leave_type character varying(50) NOT NULL,
    leave_details jsonb,
    start_date date,
    end_date date,
    days numeric(6,1),
    reason text,
    commutation character varying(30),
    status character varying(20) DEFAULT 'Pending'::character varying,
    date_filed date,
    approved_by character varying(20),
    approved_date date,
    hr_action jsonb,
    created_at timestamp with time zone DEFAULT now(),
    leave_code character varying(20),
    working_dates jsonb DEFAULT '[]'::jsonb NOT NULL,
    attachments jsonb DEFAULT '[]'::jsonb NOT NULL,
    filing_flags jsonb DEFAULT '[]'::jsonb NOT NULL,
    required_documents jsonb DEFAULT '[]'::jsonb NOT NULL,
    filed_by character varying(20),
    filed_by_role character varying(40),
    review_remarks text,
    cancelled_at timestamp with time zone,
    cancelled_by character varying(20),
    cancel_reason text,
    updated_at timestamp with time zone DEFAULT now(),
    archived_at timestamp with time zone,
    archived_by character varying(20)
);


--
-- Name: leave_requests_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.leave_requests_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: leave_requests_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.leave_requests_id_seq OWNED BY public.leave_requests.id;


--
-- Name: license_types; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.license_types (
    id integer NOT NULL,
    name character varying(120) NOT NULL,
    description text,
    sort_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: license_types_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.license_types_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: license_types_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.license_types_id_seq OWNED BY public.license_types.id;


--
-- Name: migration_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.migration_log (
    id integer NOT NULL,
    emp_id character varying(20),
    original_salary numeric(12,2),
    assigned_grade integer,
    assigned_step integer,
    new_salary numeric(12,2),
    salary_difference numeric(12,2),
    position_title character varying(150),
    migration_date timestamp with time zone DEFAULT now(),
    migration_status character varying(20) DEFAULT 'Success'::character varying,
    notes text
);


--
-- Name: migration_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.migration_log_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: migration_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.migration_log_id_seq OWNED BY public.migration_log.id;


--
-- Name: notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notifications (
    id bigint NOT NULL,
    emp_id character varying(50) NOT NULL,
    actor_emp_id character varying(50),
    category character varying(30) NOT NULL,
    priority character varying(10) DEFAULT 'normal'::character varying NOT NULL,
    title character varying(160) NOT NULL,
    message character varying(600) NOT NULL,
    action_url character varying(300),
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    dedupe_key character varying(200),
    is_read boolean DEFAULT false NOT NULL,
    read_at timestamp with time zone,
    dismissed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT notifications_action_url_check CHECK (((action_url IS NULL) OR (((action_url)::text ~~ '/%'::text) AND ((action_url)::text !~~ '//%'::text)))),
    CONSTRAINT notifications_category_check CHECK (((category)::text = ANY ((ARRAY['leave'::character varying, 'overtime'::character varying, 'pass_slip'::character varying, 'dtr_correction'::character varying, 'announcement'::character varying, 'security'::character varying, 'system'::character varying])::text[]))),
    CONSTRAINT notifications_priority_check CHECK (((priority)::text = ANY ((ARRAY['low'::character varying, 'normal'::character varying, 'high'::character varying, 'urgent'::character varying])::text[])))
);


--
-- Name: notifications_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.notifications_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: notifications_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.notifications_id_seq OWNED BY public.notifications.id;


--
-- Name: onboarding_tasks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.onboarding_tasks (
    id integer NOT NULL,
    onboard_id character varying(20) NOT NULL,
    emp_id character varying(20),
    start_date date,
    target_completion date,
    status character varying(30) DEFAULT 'In Progress'::character varying,
    assigned_by character varying(20),
    checklist jsonb,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: onboarding_tasks_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.onboarding_tasks_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: onboarding_tasks_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.onboarding_tasks_id_seq OWNED BY public.onboarding_tasks.id;


--
-- Name: overtime_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.overtime_requests (
    id integer NOT NULL,
    overtime_id character varying(20) NOT NULL,
    emp_id character varying(20) NOT NULL,
    request_date date NOT NULL,
    overtime_date date NOT NULL,
    planned_hours numeric(4,2) NOT NULL,
    actual_hours numeric(4,2),
    reason text NOT NULL,
    work_description text,
    status character varying(20) DEFAULT 'Pending'::character varying NOT NULL,
    approved_by character varying(20),
    approved_date date,
    compensation_type character varying(10) DEFAULT 'Pay'::character varying NOT NULL,
    is_paid boolean DEFAULT false NOT NULL,
    converted_to_cto boolean DEFAULT false NOT NULL,
    remarks text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    filed_by text,
    filed_by_role text,
    memo_attachment jsonb,
    CONSTRAINT overtime_requests_compensation_type_check CHECK (((compensation_type)::text = ANY (ARRAY[('Pay'::character varying)::text, ('CTO'::character varying)::text]))),
    CONSTRAINT overtime_requests_status_check CHECK (((status)::text = ANY (ARRAY[('Pending'::character varying)::text, ('Approved'::character varying)::text, ('Rejected'::character varying)::text])))
);


--
-- Name: overtime_requests_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.overtime_requests_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: overtime_requests_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.overtime_requests_id_seq OWNED BY public.overtime_requests.id;


--
-- Name: pass_slips; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pass_slips (
    id integer NOT NULL,
    pass_slip_id character varying(20) NOT NULL,
    emp_id character varying(20) NOT NULL,
    date date NOT NULL,
    time_out time without time zone NOT NULL,
    time_in time without time zone,
    destination character varying(200),
    purpose text NOT NULL,
    status character varying(20) DEFAULT 'Pending'::character varying NOT NULL,
    approved_by character varying(20),
    approved_date date,
    remarks text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    filed_by text,
    filed_by_role text,
    CONSTRAINT pass_slips_status_check CHECK (((status)::text = ANY (ARRAY[('Pending'::character varying)::text, ('Approved'::character varying)::text, ('Rejected'::character varying)::text])))
);


--
-- Name: pass_slips_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.pass_slips_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: pass_slips_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.pass_slips_id_seq OWNED BY public.pass_slips.id;


--
-- Name: password_change_challenges; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.password_change_challenges (
    emp_id character varying(20) NOT NULL,
    code_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    session_version integer NOT NULL,
    used boolean DEFAULT false NOT NULL
);


--
-- Name: password_reset_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.password_reset_requests (
    id bigint NOT NULL,
    emp_id character varying(20) NOT NULL,
    status character varying(20) DEFAULT 'Pending'::character varying NOT NULL,
    requested_at timestamp with time zone DEFAULT now() NOT NULL,
    reviewed_by character varying(20),
    reviewed_at timestamp with time zone,
    code_hash text,
    expires_at timestamp with time zone,
    attempts integer DEFAULT 0 NOT NULL,
    session_version integer,
    completed_at timestamp with time zone
);


--
-- Name: password_reset_requests_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.password_reset_requests_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: password_reset_requests_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.password_reset_requests_id_seq OWNED BY public.password_reset_requests.id;


--
-- Name: password_reset_tokens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.password_reset_tokens (
    id integer NOT NULL,
    emp_id character varying(20),
    token text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    used boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: password_reset_tokens_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.password_reset_tokens_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: password_reset_tokens_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.password_reset_tokens_id_seq OWNED BY public.password_reset_tokens.id;


--
-- Name: payroll_adjustments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payroll_adjustments (
    id integer NOT NULL,
    payroll_id character varying(50) NOT NULL,
    emp_id character varying(20) NOT NULL,
    adjustment_type character varying(20) NOT NULL,
    category character varying(50) NOT NULL,
    description text NOT NULL,
    amount numeric(12,2) NOT NULL,
    created_by character varying(20) NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    earning_type_id integer,
    archived_at timestamp with time zone,
    archived_by character varying(20),
    CONSTRAINT payroll_adjustments_adjustment_type_check CHECK (((adjustment_type)::text = ANY (ARRAY[('addition'::character varying)::text, ('deduction'::character varying)::text]))),
    CONSTRAINT payroll_adjustments_amount_check CHECK ((amount > (0)::numeric))
);


--
-- Name: payroll_adjustments_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.payroll_adjustments_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: payroll_adjustments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.payroll_adjustments_id_seq OWNED BY public.payroll_adjustments.id;


--
-- Name: payroll_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payroll_records (
    id integer NOT NULL,
    payroll_id character varying(30) NOT NULL,
    emp_id character varying(20),
    period_start date NOT NULL,
    period_end date NOT NULL,
    basic_pay numeric(12,2),
    allowances jsonb,
    deductions jsonb,
    net_pay numeric(12,2),
    status character varying(20) DEFAULT 'Draft'::character varying,
    created_at timestamp with time zone DEFAULT now(),
    adjusted_net_pay numeric(12,2),
    updated_at timestamp with time zone DEFAULT now(),
    holiday_pay numeric(12,2) DEFAULT 0,
    computation_details jsonb,
    is_archived boolean DEFAULT false NOT NULL,
    archived_at timestamp with time zone,
    archived_by character varying(20)
);


--
-- Name: payroll_records_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.payroll_records_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: payroll_records_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.payroll_records_id_seq OWNED BY public.payroll_records.id;


--
-- Name: payroll_schedules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payroll_schedules (
    id integer NOT NULL,
    schedule_name character varying(100) NOT NULL,
    employee_type character varying(20) NOT NULL,
    period_start date NOT NULL,
    period_end date NOT NULL,
    payment_date date NOT NULL,
    status character varying(20) DEFAULT 'Scheduled'::character varying,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: payroll_schedules_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.payroll_schedules_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: payroll_schedules_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.payroll_schedules_id_seq OWNED BY public.payroll_schedules.id;


--
-- Name: pds_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pds_records (
    id bigint NOT NULL,
    data jsonb NOT NULL,
    source_sha256 text NOT NULL,
    source_name text,
    imported_at timestamp with time zone DEFAULT now() NOT NULL,
    surname text GENERATED ALWAYS AS (((data -> 'personal'::text) ->> 'surname'::text)) STORED,
    first_name text GENERATED ALWAYS AS (((data -> 'personal'::text) ->> 'first_name'::text)) STORED,
    tin_no text GENERATED ALWAYS AS (((data -> 'personal'::text) ->> 'tin_no'::text)) STORED,
    source_xlsx bytea,
    emp_id character varying(20)
);


--
-- Name: pds_records_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.pds_records_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: pds_records_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.pds_records_id_seq OWNED BY public.pds_records.id;


--
-- Name: performance_reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.performance_reviews (
    review_id integer NOT NULL,
    emp_id character varying(20),
    review_date date NOT NULL,
    rating character varying(50) NOT NULL,
    reviewer_id character varying(20),
    comments text,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: performance_reviews_review_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.performance_reviews_review_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: performance_reviews_review_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.performance_reviews_review_id_seq OWNED BY public.performance_reviews.review_id;


--
-- Name: plantilla_positions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.plantilla_positions (
    id integer NOT NULL,
    item_number character varying(40) NOT NULL,
    item_code character varying(40),
    position_title character varying(160) NOT NULL,
    salary_grade integer NOT NULL,
    appointment_status character varying(20) DEFAULT 'PERMANENT'::character varying NOT NULL,
    plantilla_department_id integer NOT NULL,
    plantilla_division_id integer,
    occupancy_status character varying(10) DEFAULT 'VACANT'::character varying NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    plantilla_sub_unit_id integer,
    archived_at timestamp with time zone,
    archived_by character varying(20),
    CONSTRAINT plantilla_positions_appointment_status_check CHECK (((appointment_status)::text = ANY (ARRAY[('PERMANENT'::character varying)::text, ('CO-TERMINUS'::character varying)::text, ('CONTRACTUAL'::character varying)::text, ('CASUAL'::character varying)::text]))),
    CONSTRAINT plantilla_positions_occupancy_status_check CHECK (((occupancy_status)::text = ANY (ARRAY[('FILLED'::character varying)::text, ('VACANT'::character varying)::text]))),
    CONSTRAINT plantilla_positions_salary_grade_check CHECK (((salary_grade >= 1) AND (salary_grade <= 33)))
);


--
-- Name: plantilla_positions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.plantilla_positions_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: plantilla_positions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.plantilla_positions_id_seq OWNED BY public.plantilla_positions.id;


--
-- Name: positions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.positions (
    id integer NOT NULL,
    title character varying(150) NOT NULL,
    salary_grade_id integer NOT NULL,
    department character varying(100),
    education_requirement text,
    eligibility_requirement text,
    reports_to_position_id integer,
    position_level character varying(20),
    is_active boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    employment_type_id integer,
    CONSTRAINT positions_position_level_check CHECK (((position_level)::text = ANY (ARRAY[('Entry'::character varying)::text, ('Mid'::character varying)::text, ('Senior'::character varying)::text, ('Executive'::character varying)::text])))
);


--
-- Name: positions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.positions_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: positions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.positions_id_seq OWNED BY public.positions.id;


--
-- Name: profile_photos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.profile_photos (
    id uuid NOT NULL,
    emp_id character varying(20) NOT NULL,
    filepath text NOT NULL,
    mimetype character varying(40) NOT NULL,
    file_size integer NOT NULL,
    uploaded_at timestamp with time zone DEFAULT now() NOT NULL,
    archived_at timestamp with time zone,
    archived_by character varying(20),
    CONSTRAINT profile_photos_file_size_check CHECK (((file_size >= 1) AND (file_size <= 1048576))),
    CONSTRAINT profile_photos_mimetype_check CHECK (((mimetype)::text = 'image/jpeg'::text))
);


--
-- Name: promotion_calculations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.promotion_calculations (
    calculation_id integer NOT NULL,
    emp_id character varying(20),
    credential_score numeric(5,2) NOT NULL,
    performance_score numeric(5,2) NOT NULL,
    attendance_score numeric(5,2) NOT NULL,
    promotion_points numeric(5,2) NOT NULL,
    calculated_at timestamp with time zone DEFAULT now(),
    calculation_trigger character varying(100)
);


--
-- Name: promotion_calculations_calculation_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.promotion_calculations_calculation_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: promotion_calculations_calculation_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.promotion_calculations_calculation_id_seq OWNED BY public.promotion_calculations.calculation_id;


--
-- Name: promotion_list_candidates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.promotion_list_candidates (
    id integer NOT NULL,
    list_id integer,
    emp_id character varying(20),
    promotion_points numeric(5,2) NOT NULL,
    rank integer NOT NULL,
    status character varying(50) DEFAULT 'Pending Managerial Approval'::character varying,
    notes text
);


--
-- Name: promotion_list_candidates_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.promotion_list_candidates_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: promotion_list_candidates_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.promotion_list_candidates_id_seq OWNED BY public.promotion_list_candidates.id;


--
-- Name: promotion_lists; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.promotion_lists (
    list_id integer NOT NULL,
    list_name character varying(255) NOT NULL,
    created_by character varying(20),
    created_at timestamp with time zone DEFAULT now(),
    finalized_at timestamp with time zone,
    status character varying(20) DEFAULT 'Draft'::character varying
);


--
-- Name: promotion_lists_list_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.promotion_lists_list_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: promotion_lists_list_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.promotion_lists_list_id_seq OWNED BY public.promotion_lists.list_id;


--
-- Name: promotion_requirements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.promotion_requirements (
    id integer NOT NULL,
    req_id character varying(20) NOT NULL,
    target_position character varying(150),
    from_position character varying(150),
    min_years_service integer,
    min_training_hours integer,
    required_certifications jsonb,
    min_performance_rating character varying(50),
    education character varying(255),
    eligibility character varying(100),
    created_at timestamp with time zone DEFAULT now(),
    from_position_id integer,
    to_position_id integer
);


--
-- Name: promotion_requirements_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.promotion_requirements_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: promotion_requirements_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.promotion_requirements_id_seq OWNED BY public.promotion_requirements.id;


--
-- Name: promotion_thresholds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.promotion_thresholds (
    threshold_id integer NOT NULL,
    position_level character varying(100),
    department character varying(100),
    threshold_value numeric(5,2) NOT NULL,
    effective_from date NOT NULL,
    effective_to date,
    created_by character varying(20),
    created_at timestamp with time zone DEFAULT now(),
    CONSTRAINT promotion_thresholds_threshold_value_check CHECK (((threshold_value >= (0)::numeric) AND (threshold_value <= (100)::numeric)))
);


--
-- Name: promotion_thresholds_threshold_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.promotion_thresholds_threshold_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: promotion_thresholds_threshold_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.promotion_thresholds_threshold_id_seq OWNED BY public.promotion_thresholds.threshold_id;


--
-- Name: recalculation_queue; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.recalculation_queue (
    queue_id integer NOT NULL,
    emp_id character varying(20),
    trigger_type character varying(100) NOT NULL,
    trigger_details text,
    queued_at timestamp with time zone DEFAULT now(),
    processed_at timestamp with time zone,
    status character varying(20) DEFAULT 'pending'::character varying
);


--
-- Name: recalculation_queue_queue_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.recalculation_queue_queue_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: recalculation_queue_queue_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.recalculation_queue_queue_id_seq OWNED BY public.recalculation_queue.queue_id;


--
-- Name: salary_grades; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.salary_grades (
    id integer NOT NULL,
    grade integer NOT NULL,
    step integer NOT NULL,
    monthly_salary numeric(12,2) NOT NULL,
    effective_date date DEFAULT CURRENT_DATE NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT salary_grades_check CHECK ((((grade = 33) AND (step <= 2)) OR ((grade < 33) AND (step <= 8)))),
    CONSTRAINT salary_grades_grade_check CHECK (((grade >= 1) AND (grade <= 33))),
    CONSTRAINT salary_grades_monthly_salary_check CHECK ((monthly_salary > (0)::numeric)),
    CONSTRAINT salary_grades_step_check CHECK (((step >= 1) AND (step <= 8)))
);


--
-- Name: salary_grades_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.salary_grades_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: salary_grades_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.salary_grades_id_seq OWNED BY public.salary_grades.id;


--
-- Name: saln_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.saln_records (
    id integer NOT NULL,
    emp_id character varying(20) NOT NULL,
    year integer NOT NULL,
    submission_date date,
    assets jsonb DEFAULT '{}'::jsonb,
    liabilities jsonb DEFAULT '{}'::jsonb,
    net_worth numeric(15,2),
    business_interests jsonb DEFAULT '[]'::jsonb,
    financial_connections jsonb DEFAULT '[]'::jsonb,
    relatives_in_government jsonb DEFAULT '[]'::jsonb,
    document_path character varying(500),
    status character varying(30) DEFAULT 'Pending'::character varying NOT NULL,
    reviewed_by character varying(20),
    reviewed_date date,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    archived_at timestamp with time zone,
    archived_by character varying(50),
    CONSTRAINT saln_records_status_check CHECK (((status)::text = ANY (ARRAY[('Pending'::character varying)::text, ('Submitted'::character varying)::text, ('Under Review'::character varying)::text, ('Approved'::character varying)::text, ('Rejected'::character varying)::text]))),
    CONSTRAINT saln_records_year_check CHECK (((year >= 1990) AND (year <= 2100)))
);


--
-- Name: saln_records_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.saln_records_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: saln_records_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.saln_records_id_seq OWNED BY public.saln_records.id;


--
-- Name: sub_units; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sub_units (
    id integer CONSTRAINT sections_id_not_null NOT NULL,
    department_id integer CONSTRAINT sections_department_id_not_null NOT NULL,
    division_id integer,
    name character varying(160) CONSTRAINT sections_name_not_null NOT NULL,
    code character varying(40),
    is_active boolean DEFAULT true CONSTRAINT sections_is_active_not_null NOT NULL,
    created_at timestamp with time zone DEFAULT now() CONSTRAINT sections_created_at_not_null NOT NULL,
    updated_at timestamp with time zone DEFAULT now() CONSTRAINT sections_updated_at_not_null NOT NULL,
    description character varying(160),
    display_name text GENERATED ALWAYS AS ((((name)::text || ' - '::text) || (description)::text)) STORED,
    CONSTRAINT chk_sub_unit_label CHECK ((((name)::text ~ '^Sub Unit [1-9][0-9]*$'::text) AND (NULLIF(TRIM(BOTH FROM description), ''::text) IS NOT NULL)))
);


--
-- Name: sections_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.sections_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: sections_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.sections_id_seq OWNED BY public.sub_units.id;


--
-- Name: shift_change_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.shift_change_requests (
    id integer NOT NULL,
    request_id character varying(20) NOT NULL,
    emp_id character varying(20) NOT NULL,
    current_shift_id integer NOT NULL,
    requested_shift_id integer NOT NULL,
    change_type character varying(20) DEFAULT 'Temporary'::character varying NOT NULL,
    effective_date date NOT NULL,
    end_date date,
    reason text NOT NULL,
    status character varying(20) DEFAULT 'Pending'::character varying NOT NULL,
    approved_by character varying(20),
    approved_date date,
    remarks text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    archived_at timestamp with time zone,
    archived_by character varying(20),
    CONSTRAINT chk_shift_change_dates CHECK (((end_date IS NULL) OR (end_date >= effective_date))),
    CONSTRAINT shift_change_requests_change_type_check CHECK (((change_type)::text = ANY (ARRAY[('Temporary'::character varying)::text, ('Permanent'::character varying)::text]))),
    CONSTRAINT shift_change_requests_status_check CHECK (((status)::text = ANY (ARRAY[('Pending'::character varying)::text, ('Approved'::character varying)::text, ('Rejected'::character varying)::text])))
);


--
-- Name: shift_change_requests_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.shift_change_requests_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: shift_change_requests_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.shift_change_requests_id_seq OWNED BY public.shift_change_requests.id;


--
-- Name: shift_templates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.shift_templates (
    id integer NOT NULL,
    shift_name character varying(100) NOT NULL,
    shift_code character varying(20) NOT NULL,
    time_in time without time zone NOT NULL,
    time_out time without time zone NOT NULL,
    break_duration integer DEFAULT 60 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    shift_type character varying(10) DEFAULT 'FIXED'::character varying NOT NULL,
    flexi_window_start time without time zone,
    required_hours numeric(4,2) DEFAULT 8.00 NOT NULL,
    archived_at timestamp with time zone,
    archived_by character varying(20),
    CONSTRAINT chk_shift_time CHECK ((((shift_type)::text = 'FLEXI'::text) OR (time_out > time_in))),
    CONSTRAINT shift_templates_break_duration_check CHECK ((break_duration >= 0)),
    CONSTRAINT shift_templates_shift_type_check CHECK (((shift_type)::text = ANY (ARRAY[('FIXED'::character varying)::text, ('FLEXI'::character varying)::text])))
);


--
-- Name: shift_templates_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.shift_templates_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: shift_templates_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.shift_templates_id_seq OWNED BY public.shift_templates.id;


--
-- Name: tax_distribution_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tax_distribution_settings (
    id integer NOT NULL,
    bonus_type character varying(50) NOT NULL,
    counts_toward_threshold boolean DEFAULT true,
    is_active boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: tax_distribution_settings_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.tax_distribution_settings_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: tax_distribution_settings_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.tax_distribution_settings_id_seq OWNED BY public.tax_distribution_settings.id;


--
-- Name: tax_distributions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tax_distributions (
    id integer NOT NULL,
    emp_id character varying(20),
    tax_year integer NOT NULL,
    bonus_type character varying(50) NOT NULL,
    total_bonus_amount numeric(12,2) NOT NULL,
    taxable_amount numeric(12,2) NOT NULL,
    total_tax_due numeric(12,2) NOT NULL,
    monthly_deduction numeric(12,2) NOT NULL,
    distribution_months integer NOT NULL,
    months_remaining integer NOT NULL,
    start_date date NOT NULL,
    end_date date NOT NULL,
    status character varying(20) DEFAULT 'Active'::character varying,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: tax_distributions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.tax_distributions_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: tax_distributions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.tax_distributions_id_seq OWNED BY public.tax_distributions.id;


--
-- Name: training_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.training_records (
    id integer NOT NULL,
    training_id character varying(20) NOT NULL,
    emp_id character varying(20),
    title character varying(255) NOT NULL,
    provider character varying(255),
    type character varying(50),
    date_completed date,
    hours integer,
    certificate_no character varying(100),
    status character varying(30) DEFAULT 'Pending'::character varying,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: training_records_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.training_records_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: training_records_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.training_records_id_seq OWNED BY public.training_records.id;


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id integer NOT NULL,
    emp_id character varying(20),
    password_hash character varying(255) NOT NULL,
    role character varying(50) DEFAULT 'Regular Employee'::character varying NOT NULL,
    is_active boolean DEFAULT true,
    last_login timestamp with time zone,
    created_at timestamp with time zone DEFAULT now(),
    email_verified boolean DEFAULT true NOT NULL,
    mfa_enabled boolean DEFAULT false NOT NULL,
    mfa_secret character varying(64),
    mfa_pending_secret character varying(64),
    must_change_password boolean DEFAULT false NOT NULL,
    session_version integer DEFAULT 0 NOT NULL
);


--
-- Name: users_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.users_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: users_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.users_id_seq OWNED BY public.users.id;


--
-- Name: work_suspensions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.work_suspensions (
    id integer NOT NULL,
    suspension_date date NOT NULL,
    suspension_type character varying(50) NOT NULL,
    reason text,
    affected_areas text,
    announced_by character varying(20),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    archived_at timestamp with time zone,
    archived_by character varying(20),
    CONSTRAINT work_suspensions_suspension_type_check CHECK (((suspension_type)::text = ANY (ARRAY[('Weather'::character varying)::text, ('Emergency'::character varying)::text, ('Government Order'::character varying)::text, ('Other'::character varying)::text])))
);


--
-- Name: work_suspensions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.work_suspensions_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: work_suspensions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.work_suspensions_id_seq OWNED BY public.work_suspensions.id;


--
-- Name: administrative_case_types id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.administrative_case_types ALTER COLUMN id SET DEFAULT nextval('public.administrative_case_types_id_seq'::regclass);


--
-- Name: administrative_cases id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.administrative_cases ALTER COLUMN id SET DEFAULT nextval('public.administrative_cases_id_seq'::regclass);


--
-- Name: announcement_reads id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.announcement_reads ALTER COLUMN id SET DEFAULT nextval('public.announcement_reads_id_seq'::regclass);


--
-- Name: announcements id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.announcements ALTER COLUMN id SET DEFAULT nextval('public.announcements_id_seq'::regclass);


--
-- Name: attendance id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance ALTER COLUMN id SET DEFAULT nextval('public.attendance_id_seq'::regclass);


--
-- Name: attendance_flags flag_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_flags ALTER COLUMN flag_id SET DEFAULT nextval('public.attendance_flags_flag_id_seq'::regclass);


--
-- Name: attendance_simulation_sessions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_simulation_sessions ALTER COLUMN id SET DEFAULT nextval('public.attendance_simulation_sessions_id_seq'::regclass);


--
-- Name: attendance_statuses id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_statuses ALTER COLUMN id SET DEFAULT nextval('public.attendance_statuses_id_seq'::regclass);


--
-- Name: audit_logs id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_logs ALTER COLUMN id SET DEFAULT nextval('public.audit_logs_id_seq'::regclass);


--
-- Name: audit_trail id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_trail ALTER COLUMN id SET DEFAULT nextval('public.audit_trail_id_seq'::regclass);


--
-- Name: biometric_punches id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.biometric_punches ALTER COLUMN id SET DEFAULT nextval('public.biometric_punches_id_seq1'::regclass);


--
-- Name: biometric_punches_raw id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.biometric_punches_raw ALTER COLUMN id SET DEFAULT nextval('public.biometric_punches_id_seq'::regclass);


--
-- Name: compliance_review_requests id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.compliance_review_requests ALTER COLUMN id SET DEFAULT nextval('public.compliance_review_requests_id_seq'::regclass);


--
-- Name: credential_uploads upload_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.credential_uploads ALTER COLUMN upload_id SET DEFAULT nextval('public.credential_uploads_upload_id_seq'::regclass);


--
-- Name: crosschex_webhook_log id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.crosschex_webhook_log ALTER COLUMN id SET DEFAULT nextval('public.crosschex_webhook_log_id_seq'::regclass);


--
-- Name: cto_balances id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cto_balances ALTER COLUMN id SET DEFAULT nextval('public.cto_balances_id_seq'::regclass);


--
-- Name: cto_requests id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cto_requests ALTER COLUMN id SET DEFAULT nextval('public.cto_requests_id_seq'::regclass);


--
-- Name: deduction_types id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deduction_types ALTER COLUMN id SET DEFAULT nextval('public.deduction_types_id_seq'::regclass);


--
-- Name: departments id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.departments ALTER COLUMN id SET DEFAULT nextval('public.departments_id_seq'::regclass);


--
-- Name: divisions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.divisions ALTER COLUMN id SET DEFAULT nextval('public.divisions_id_seq'::regclass);


--
-- Name: document_access_log id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_access_log ALTER COLUMN id SET DEFAULT nextval('public.document_access_log_id_seq'::regclass);


--
-- Name: domain_outbox id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.domain_outbox ALTER COLUMN id SET DEFAULT nextval('public.domain_outbox_id_seq'::regclass);


--
-- Name: dtr_corrections id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dtr_corrections ALTER COLUMN id SET DEFAULT nextval('public.dtr_corrections_id_seq'::regclass);


--
-- Name: earning_types id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.earning_types ALTER COLUMN id SET DEFAULT nextval('public.earning_types_id_seq'::regclass);


--
-- Name: employee_deductions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_deductions ALTER COLUMN id SET DEFAULT nextval('public.employee_deductions_id_seq'::regclass);


--
-- Name: employee_documents id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_documents ALTER COLUMN id SET DEFAULT nextval('public.employee_documents_id_seq'::regclass);


--
-- Name: employee_earnings id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_earnings ALTER COLUMN id SET DEFAULT nextval('public.employee_earnings_id_seq'::regclass);


--
-- Name: employee_licenses id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_licenses ALTER COLUMN id SET DEFAULT nextval('public.employee_licenses_id_seq'::regclass);


--
-- Name: employee_shifts id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_shifts ALTER COLUMN id SET DEFAULT nextval('public.employee_shifts_id_seq'::regclass);


--
-- Name: employees id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employees ALTER COLUMN id SET DEFAULT nextval('public.employees_id_seq'::regclass);


--
-- Name: employment_actions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employment_actions ALTER COLUMN id SET DEFAULT nextval('public.employment_actions_id_seq'::regclass);


--
-- Name: employment_history id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employment_history ALTER COLUMN id SET DEFAULT nextval('public.employment_history_id_seq'::regclass);


--
-- Name: employment_types id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employment_types ALTER COLUMN id SET DEFAULT nextval('public.employment_types_id_seq'::regclass);


--
-- Name: external_leave_records id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.external_leave_records ALTER COLUMN id SET DEFAULT nextval('public.external_leave_records_id_seq'::regclass);


--
-- Name: holidays id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.holidays ALTER COLUMN id SET DEFAULT nextval('public.holidays_id_seq'::regclass);


--
-- Name: internal_reports id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.internal_reports ALTER COLUMN id SET DEFAULT nextval('public.internal_reports_id_seq'::regclass);


--
-- Name: issuing_authorities id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.issuing_authorities ALTER COLUMN id SET DEFAULT nextval('public.issuing_authorities_id_seq'::regclass);


--
-- Name: leave_balances id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_balances ALTER COLUMN id SET DEFAULT nextval('public.leave_balances_id_seq'::regclass);


--
-- Name: leave_credit_ledger id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_credit_ledger ALTER COLUMN id SET DEFAULT nextval('public.leave_credit_ledger_id_seq'::regclass);


--
-- Name: leave_requests id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_requests ALTER COLUMN id SET DEFAULT nextval('public.leave_requests_id_seq'::regclass);


--
-- Name: license_types id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.license_types ALTER COLUMN id SET DEFAULT nextval('public.license_types_id_seq'::regclass);


--
-- Name: migration_log id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.migration_log ALTER COLUMN id SET DEFAULT nextval('public.migration_log_id_seq'::regclass);


--
-- Name: notifications id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications ALTER COLUMN id SET DEFAULT nextval('public.notifications_id_seq'::regclass);


--
-- Name: onboarding_tasks id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.onboarding_tasks ALTER COLUMN id SET DEFAULT nextval('public.onboarding_tasks_id_seq'::regclass);


--
-- Name: overtime_requests id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.overtime_requests ALTER COLUMN id SET DEFAULT nextval('public.overtime_requests_id_seq'::regclass);


--
-- Name: pass_slips id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pass_slips ALTER COLUMN id SET DEFAULT nextval('public.pass_slips_id_seq'::regclass);


--
-- Name: password_reset_requests id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_reset_requests ALTER COLUMN id SET DEFAULT nextval('public.password_reset_requests_id_seq'::regclass);


--
-- Name: password_reset_tokens id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_reset_tokens ALTER COLUMN id SET DEFAULT nextval('public.password_reset_tokens_id_seq'::regclass);


--
-- Name: payroll_adjustments id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_adjustments ALTER COLUMN id SET DEFAULT nextval('public.payroll_adjustments_id_seq'::regclass);


--
-- Name: payroll_records id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_records ALTER COLUMN id SET DEFAULT nextval('public.payroll_records_id_seq'::regclass);


--
-- Name: payroll_schedules id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_schedules ALTER COLUMN id SET DEFAULT nextval('public.payroll_schedules_id_seq'::regclass);


--
-- Name: pds_records id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pds_records ALTER COLUMN id SET DEFAULT nextval('public.pds_records_id_seq'::regclass);


--
-- Name: performance_reviews review_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.performance_reviews ALTER COLUMN review_id SET DEFAULT nextval('public.performance_reviews_review_id_seq'::regclass);


--
-- Name: plantilla_positions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plantilla_positions ALTER COLUMN id SET DEFAULT nextval('public.plantilla_positions_id_seq'::regclass);


--
-- Name: positions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.positions ALTER COLUMN id SET DEFAULT nextval('public.positions_id_seq'::regclass);


--
-- Name: promotion_calculations calculation_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_calculations ALTER COLUMN calculation_id SET DEFAULT nextval('public.promotion_calculations_calculation_id_seq'::regclass);


--
-- Name: promotion_list_candidates id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_list_candidates ALTER COLUMN id SET DEFAULT nextval('public.promotion_list_candidates_id_seq'::regclass);


--
-- Name: promotion_lists list_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_lists ALTER COLUMN list_id SET DEFAULT nextval('public.promotion_lists_list_id_seq'::regclass);


--
-- Name: promotion_requirements id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_requirements ALTER COLUMN id SET DEFAULT nextval('public.promotion_requirements_id_seq'::regclass);


--
-- Name: promotion_thresholds threshold_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_thresholds ALTER COLUMN threshold_id SET DEFAULT nextval('public.promotion_thresholds_threshold_id_seq'::regclass);


--
-- Name: recalculation_queue queue_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recalculation_queue ALTER COLUMN queue_id SET DEFAULT nextval('public.recalculation_queue_queue_id_seq'::regclass);


--
-- Name: salary_grades id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.salary_grades ALTER COLUMN id SET DEFAULT nextval('public.salary_grades_id_seq'::regclass);


--
-- Name: saln_records id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saln_records ALTER COLUMN id SET DEFAULT nextval('public.saln_records_id_seq'::regclass);


--
-- Name: shift_change_requests id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shift_change_requests ALTER COLUMN id SET DEFAULT nextval('public.shift_change_requests_id_seq'::regclass);


--
-- Name: shift_templates id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shift_templates ALTER COLUMN id SET DEFAULT nextval('public.shift_templates_id_seq'::regclass);


--
-- Name: sub_units id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sub_units ALTER COLUMN id SET DEFAULT nextval('public.sections_id_seq'::regclass);


--
-- Name: tax_distribution_settings id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tax_distribution_settings ALTER COLUMN id SET DEFAULT nextval('public.tax_distribution_settings_id_seq'::regclass);


--
-- Name: tax_distributions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tax_distributions ALTER COLUMN id SET DEFAULT nextval('public.tax_distributions_id_seq'::regclass);


--
-- Name: training_records id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_records ALTER COLUMN id SET DEFAULT nextval('public.training_records_id_seq'::regclass);


--
-- Name: users id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users ALTER COLUMN id SET DEFAULT nextval('public.users_id_seq'::regclass);


--
-- Name: work_suspensions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.work_suspensions ALTER COLUMN id SET DEFAULT nextval('public.work_suspensions_id_seq'::regclass);


--
-- Name: administrative_case_types administrative_case_types_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.administrative_case_types
    ADD CONSTRAINT administrative_case_types_pkey PRIMARY KEY (id);


--
-- Name: administrative_cases administrative_cases_case_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.administrative_cases
    ADD CONSTRAINT administrative_cases_case_number_key UNIQUE (case_number);


--
-- Name: administrative_cases administrative_cases_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.administrative_cases
    ADD CONSTRAINT administrative_cases_pkey PRIMARY KEY (id);


--
-- Name: announcement_reads announcement_reads_announcement_id_emp_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.announcement_reads
    ADD CONSTRAINT announcement_reads_announcement_id_emp_id_key UNIQUE (announcement_id, emp_id);


--
-- Name: announcement_reads announcement_reads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.announcement_reads
    ADD CONSTRAINT announcement_reads_pkey PRIMARY KEY (id);


--
-- Name: announcements announcements_announcement_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.announcements
    ADD CONSTRAINT announcements_announcement_id_key UNIQUE (announcement_id);


--
-- Name: announcements announcements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.announcements
    ADD CONSTRAINT announcements_pkey PRIMARY KEY (id);


--
-- Name: attendance_flags attendance_flags_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_flags
    ADD CONSTRAINT attendance_flags_pkey PRIMARY KEY (flag_id);


--
-- Name: attendance attendance_log_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance
    ADD CONSTRAINT attendance_log_id_key UNIQUE (log_id);


--
-- Name: attendance attendance_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance
    ADD CONSTRAINT attendance_pkey PRIMARY KEY (id);


--
-- Name: attendance_simulation_sessions attendance_simulation_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_simulation_sessions
    ADD CONSTRAINT attendance_simulation_sessions_pkey PRIMARY KEY (id);


--
-- Name: attendance_statuses attendance_statuses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_statuses
    ADD CONSTRAINT attendance_statuses_pkey PRIMARY KEY (id);


--
-- Name: audit_logs audit_logs_log_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_log_id_key UNIQUE (log_id);


--
-- Name: audit_logs audit_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_pkey PRIMARY KEY (id);


--
-- Name: audit_trail audit_trail_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_trail
    ADD CONSTRAINT audit_trail_pkey PRIMARY KEY (id);


--
-- Name: biometric_punches_raw biometric_punches_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.biometric_punches_raw
    ADD CONSTRAINT biometric_punches_pkey PRIMARY KEY (id);


--
-- Name: biometric_punches biometric_punches_pkey1; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.biometric_punches
    ADD CONSTRAINT biometric_punches_pkey1 PRIMARY KEY (id);


--
-- Name: compliance_review_requests compliance_review_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.compliance_review_requests
    ADD CONSTRAINT compliance_review_requests_pkey PRIMARY KEY (id);


--
-- Name: credential_uploads credential_uploads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.credential_uploads
    ADD CONSTRAINT credential_uploads_pkey PRIMARY KEY (upload_id);


--
-- Name: crosschex_webhook_log crosschex_webhook_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.crosschex_webhook_log
    ADD CONSTRAINT crosschex_webhook_log_pkey PRIMARY KEY (id);


--
-- Name: cto_balances cto_balances_emp_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cto_balances
    ADD CONSTRAINT cto_balances_emp_id_key UNIQUE (emp_id);


--
-- Name: cto_balances cto_balances_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cto_balances
    ADD CONSTRAINT cto_balances_pkey PRIMARY KEY (id);


--
-- Name: cto_requests cto_requests_cto_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cto_requests
    ADD CONSTRAINT cto_requests_cto_id_key UNIQUE (cto_id);


--
-- Name: cto_requests cto_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cto_requests
    ADD CONSTRAINT cto_requests_pkey PRIMARY KEY (id);


--
-- Name: deduction_types deduction_types_deduction_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deduction_types
    ADD CONSTRAINT deduction_types_deduction_code_key UNIQUE (deduction_code);


--
-- Name: deduction_types deduction_types_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deduction_types
    ADD CONSTRAINT deduction_types_pkey PRIMARY KEY (id);


--
-- Name: departments departments_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.departments
    ADD CONSTRAINT departments_code_key UNIQUE (code);


--
-- Name: departments departments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.departments
    ADD CONSTRAINT departments_pkey PRIMARY KEY (id);


--
-- Name: divisions divisions_department_id_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.divisions
    ADD CONSTRAINT divisions_department_id_name_key UNIQUE (department_id, name);


--
-- Name: divisions divisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.divisions
    ADD CONSTRAINT divisions_pkey PRIMARY KEY (id);


--
-- Name: document_access_log document_access_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_access_log
    ADD CONSTRAINT document_access_log_pkey PRIMARY KEY (id);


--
-- Name: document_subfolders document_subfolders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_subfolders
    ADD CONSTRAINT document_subfolders_pkey PRIMARY KEY (slot);


--
-- Name: domain_outbox domain_outbox_event_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.domain_outbox
    ADD CONSTRAINT domain_outbox_event_id_key UNIQUE (event_id);


--
-- Name: domain_outbox domain_outbox_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.domain_outbox
    ADD CONSTRAINT domain_outbox_pkey PRIMARY KEY (id);


--
-- Name: dtr_corrections dtr_corrections_correction_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dtr_corrections
    ADD CONSTRAINT dtr_corrections_correction_id_key UNIQUE (correction_id);


--
-- Name: dtr_corrections dtr_corrections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dtr_corrections
    ADD CONSTRAINT dtr_corrections_pkey PRIMARY KEY (id);


--
-- Name: earning_types earning_types_earning_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.earning_types
    ADD CONSTRAINT earning_types_earning_code_key UNIQUE (earning_code);


--
-- Name: earning_types earning_types_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.earning_types
    ADD CONSTRAINT earning_types_pkey PRIMARY KEY (id);


--
-- Name: email_verification_tokens email_verification_tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_verification_tokens
    ADD CONSTRAINT email_verification_tokens_pkey PRIMARY KEY (emp_id);


--
-- Name: employee_compliance_deadlines employee_compliance_deadlines_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_compliance_deadlines
    ADD CONSTRAINT employee_compliance_deadlines_pkey PRIMARY KEY (emp_id);


--
-- Name: employee_deductions employee_deductions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_deductions
    ADD CONSTRAINT employee_deductions_pkey PRIMARY KEY (id);


--
-- Name: employee_document_folders employee_document_folders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_document_folders
    ADD CONSTRAINT employee_document_folders_pkey PRIMARY KEY (emp_id, slot);


--
-- Name: employee_documents employee_documents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_documents
    ADD CONSTRAINT employee_documents_pkey PRIMARY KEY (id);


--
-- Name: employee_earnings employee_earnings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_earnings
    ADD CONSTRAINT employee_earnings_pkey PRIMARY KEY (id);


--
-- Name: employee_licenses employee_licenses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_licenses
    ADD CONSTRAINT employee_licenses_pkey PRIMARY KEY (id);


--
-- Name: employee_shifts employee_shifts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_shifts
    ADD CONSTRAINT employee_shifts_pkey PRIMARY KEY (id);


--
-- Name: employees employees_emp_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employees
    ADD CONSTRAINT employees_emp_id_key UNIQUE (emp_id);


--
-- Name: employees employees_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employees
    ADD CONSTRAINT employees_pkey PRIMARY KEY (id);


--
-- Name: employment_actions employment_actions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employment_actions
    ADD CONSTRAINT employment_actions_pkey PRIMARY KEY (id);


--
-- Name: employment_history employment_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employment_history
    ADD CONSTRAINT employment_history_pkey PRIMARY KEY (id);


--
-- Name: employment_types employment_types_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employment_types
    ADD CONSTRAINT employment_types_code_key UNIQUE (code);


--
-- Name: employment_types employment_types_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employment_types
    ADD CONSTRAINT employment_types_name_key UNIQUE (name);


--
-- Name: employment_types employment_types_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employment_types
    ADD CONSTRAINT employment_types_pkey PRIMARY KEY (id);


--
-- Name: external_leave_records external_leave_records_external_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.external_leave_records
    ADD CONSTRAINT external_leave_records_external_id_key UNIQUE (external_id);


--
-- Name: external_leave_records external_leave_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.external_leave_records
    ADD CONSTRAINT external_leave_records_pkey PRIMARY KEY (id);


--
-- Name: holidays holidays_holiday_date_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.holidays
    ADD CONSTRAINT holidays_holiday_date_key UNIQUE (holiday_date);


--
-- Name: holidays holidays_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.holidays
    ADD CONSTRAINT holidays_pkey PRIMARY KEY (id);


--
-- Name: hris_live_refresh_identity hris_live_refresh_identity_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hris_live_refresh_identity
    ADD CONSTRAINT hris_live_refresh_identity_pkey PRIMARY KEY (singleton);


--
-- Name: integration_sync_state integration_sync_state_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.integration_sync_state
    ADD CONSTRAINT integration_sync_state_pkey PRIMARY KEY (integration);


--
-- Name: internal_reports internal_reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.internal_reports
    ADD CONSTRAINT internal_reports_pkey PRIMARY KEY (id);


--
-- Name: issuing_authorities issuing_authorities_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.issuing_authorities
    ADD CONSTRAINT issuing_authorities_name_key UNIQUE (name);


--
-- Name: issuing_authorities issuing_authorities_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.issuing_authorities
    ADD CONSTRAINT issuing_authorities_pkey PRIMARY KEY (id);


--
-- Name: leave_balances leave_balances_emp_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_balances
    ADD CONSTRAINT leave_balances_emp_id_key UNIQUE (emp_id);


--
-- Name: leave_balances leave_balances_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_balances
    ADD CONSTRAINT leave_balances_pkey PRIMARY KEY (id);


--
-- Name: leave_credit_ledger leave_credit_ledger_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_credit_ledger
    ADD CONSTRAINT leave_credit_ledger_pkey PRIMARY KEY (id);


--
-- Name: leave_requests leave_requests_leave_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_requests
    ADD CONSTRAINT leave_requests_leave_id_key UNIQUE (leave_id);


--
-- Name: leave_requests leave_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_requests
    ADD CONSTRAINT leave_requests_pkey PRIMARY KEY (id);


--
-- Name: license_types license_types_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.license_types
    ADD CONSTRAINT license_types_name_key UNIQUE (name);


--
-- Name: license_types license_types_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.license_types
    ADD CONSTRAINT license_types_pkey PRIMARY KEY (id);


--
-- Name: migration_log migration_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.migration_log
    ADD CONSTRAINT migration_log_pkey PRIMARY KEY (id);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);


--
-- Name: onboarding_tasks onboarding_tasks_onboard_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.onboarding_tasks
    ADD CONSTRAINT onboarding_tasks_onboard_id_key UNIQUE (onboard_id);


--
-- Name: onboarding_tasks onboarding_tasks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.onboarding_tasks
    ADD CONSTRAINT onboarding_tasks_pkey PRIMARY KEY (id);


--
-- Name: overtime_requests overtime_requests_overtime_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.overtime_requests
    ADD CONSTRAINT overtime_requests_overtime_id_key UNIQUE (overtime_id);


--
-- Name: overtime_requests overtime_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.overtime_requests
    ADD CONSTRAINT overtime_requests_pkey PRIMARY KEY (id);


--
-- Name: pass_slips pass_slips_pass_slip_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pass_slips
    ADD CONSTRAINT pass_slips_pass_slip_id_key UNIQUE (pass_slip_id);


--
-- Name: pass_slips pass_slips_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pass_slips
    ADD CONSTRAINT pass_slips_pkey PRIMARY KEY (id);


--
-- Name: password_change_challenges password_change_challenges_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_change_challenges
    ADD CONSTRAINT password_change_challenges_pkey PRIMARY KEY (emp_id);


--
-- Name: password_reset_requests password_reset_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_reset_requests
    ADD CONSTRAINT password_reset_requests_pkey PRIMARY KEY (id);


--
-- Name: password_reset_tokens password_reset_tokens_emp_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_reset_tokens
    ADD CONSTRAINT password_reset_tokens_emp_id_key UNIQUE (emp_id);


--
-- Name: password_reset_tokens password_reset_tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_reset_tokens
    ADD CONSTRAINT password_reset_tokens_pkey PRIMARY KEY (id);


--
-- Name: payroll_adjustments payroll_adjustments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_adjustments
    ADD CONSTRAINT payroll_adjustments_pkey PRIMARY KEY (id);


--
-- Name: payroll_records payroll_records_payroll_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_records
    ADD CONSTRAINT payroll_records_payroll_id_key UNIQUE (payroll_id);


--
-- Name: payroll_records payroll_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_records
    ADD CONSTRAINT payroll_records_pkey PRIMARY KEY (id);


--
-- Name: payroll_schedules payroll_schedules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_schedules
    ADD CONSTRAINT payroll_schedules_pkey PRIMARY KEY (id);


--
-- Name: pds_records pds_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pds_records
    ADD CONSTRAINT pds_records_pkey PRIMARY KEY (id);


--
-- Name: pds_records pds_records_source_sha256_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pds_records
    ADD CONSTRAINT pds_records_source_sha256_key UNIQUE (source_sha256);


--
-- Name: performance_reviews performance_reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.performance_reviews
    ADD CONSTRAINT performance_reviews_pkey PRIMARY KEY (review_id);


--
-- Name: plantilla_positions plantilla_positions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plantilla_positions
    ADD CONSTRAINT plantilla_positions_pkey PRIMARY KEY (id);


--
-- Name: positions positions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.positions
    ADD CONSTRAINT positions_pkey PRIMARY KEY (id);


--
-- Name: positions positions_title_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.positions
    ADD CONSTRAINT positions_title_key UNIQUE (title);


--
-- Name: profile_photos profile_photos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profile_photos
    ADD CONSTRAINT profile_photos_pkey PRIMARY KEY (id);


--
-- Name: promotion_calculations promotion_calculations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_calculations
    ADD CONSTRAINT promotion_calculations_pkey PRIMARY KEY (calculation_id);


--
-- Name: promotion_list_candidates promotion_list_candidates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_list_candidates
    ADD CONSTRAINT promotion_list_candidates_pkey PRIMARY KEY (id);


--
-- Name: promotion_lists promotion_lists_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_lists
    ADD CONSTRAINT promotion_lists_pkey PRIMARY KEY (list_id);


--
-- Name: promotion_requirements promotion_requirements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_requirements
    ADD CONSTRAINT promotion_requirements_pkey PRIMARY KEY (id);


--
-- Name: promotion_requirements promotion_requirements_req_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_requirements
    ADD CONSTRAINT promotion_requirements_req_id_key UNIQUE (req_id);


--
-- Name: promotion_thresholds promotion_thresholds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_thresholds
    ADD CONSTRAINT promotion_thresholds_pkey PRIMARY KEY (threshold_id);


--
-- Name: recalculation_queue recalculation_queue_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recalculation_queue
    ADD CONSTRAINT recalculation_queue_pkey PRIMARY KEY (queue_id);


--
-- Name: salary_grades salary_grades_grade_step_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.salary_grades
    ADD CONSTRAINT salary_grades_grade_step_key UNIQUE (grade, step);


--
-- Name: salary_grades salary_grades_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.salary_grades
    ADD CONSTRAINT salary_grades_pkey PRIMARY KEY (id);


--
-- Name: saln_records saln_records_emp_id_year_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saln_records
    ADD CONSTRAINT saln_records_emp_id_year_key UNIQUE (emp_id, year);


--
-- Name: saln_records saln_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saln_records
    ADD CONSTRAINT saln_records_pkey PRIMARY KEY (id);


--
-- Name: sub_units sections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sub_units
    ADD CONSTRAINT sections_pkey PRIMARY KEY (id);


--
-- Name: shift_change_requests shift_change_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shift_change_requests
    ADD CONSTRAINT shift_change_requests_pkey PRIMARY KEY (id);


--
-- Name: shift_change_requests shift_change_requests_request_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shift_change_requests
    ADD CONSTRAINT shift_change_requests_request_id_key UNIQUE (request_id);


--
-- Name: shift_templates shift_templates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shift_templates
    ADD CONSTRAINT shift_templates_pkey PRIMARY KEY (id);


--
-- Name: shift_templates shift_templates_shift_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shift_templates
    ADD CONSTRAINT shift_templates_shift_code_key UNIQUE (shift_code);


--
-- Name: tax_distribution_settings tax_distribution_settings_bonus_type_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tax_distribution_settings
    ADD CONSTRAINT tax_distribution_settings_bonus_type_key UNIQUE (bonus_type);


--
-- Name: tax_distribution_settings tax_distribution_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tax_distribution_settings
    ADD CONSTRAINT tax_distribution_settings_pkey PRIMARY KEY (id);


--
-- Name: tax_distributions tax_distributions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tax_distributions
    ADD CONSTRAINT tax_distributions_pkey PRIMARY KEY (id);


--
-- Name: training_records training_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_records
    ADD CONSTRAINT training_records_pkey PRIMARY KEY (id);


--
-- Name: training_records training_records_training_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_records
    ADD CONSTRAINT training_records_training_id_key UNIQUE (training_id);


--
-- Name: users users_emp_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_emp_id_key UNIQUE (emp_id);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: work_suspensions work_suspensions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.work_suspensions
    ADD CONSTRAINT work_suspensions_pkey PRIMARY KEY (id);


--
-- Name: attendance_simulation_daily; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX attendance_simulation_daily ON public.attendance USING btree (emp_id, date) WHERE (is_simulated AND (archived_at IS NULL));


--
-- Name: attendance_simulation_employee_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX attendance_simulation_employee_time ON public.attendance_simulation_sessions USING btree (emp_id, effective_time_in) WHERE (archived_at IS NULL);


--
-- Name: attendance_simulation_one_open; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX attendance_simulation_one_open ON public.attendance_simulation_sessions USING btree (emp_id) WHERE ((effective_time_out IS NULL) AND (archived_at IS NULL));


--
-- Name: compliance_review_internal_report_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX compliance_review_internal_report_idx ON public.compliance_review_requests USING btree (internal_report_id);


--
-- Name: compliance_review_requests_kind_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX compliance_review_requests_kind_status_idx ON public.compliance_review_requests USING btree (kind, status, created_at);


--
-- Name: employee_compliance_due; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX employee_compliance_due ON public.employee_compliance_deadlines USING btree (due_at, emp_id);


--
-- Name: idx_announcement_reads_ann; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_announcement_reads_ann ON public.announcement_reads USING btree (announcement_id);


--
-- Name: idx_announcement_reads_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_announcement_reads_emp ON public.announcement_reads USING btree (emp_id);


--
-- Name: idx_announcements_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_announcements_created ON public.announcements USING btree (created_at DESC);


--
-- Name: idx_announcements_published; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_announcements_published ON public.announcements USING btree (is_published);


--
-- Name: idx_announcements_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_announcements_type ON public.announcements USING btree (announcement_type);


--
-- Name: idx_attendance_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_attendance_active ON public.attendance USING btree (emp_id, date) WHERE (archived_at IS NULL);


--
-- Name: idx_attendance_active_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_attendance_active_date ON public.attendance USING btree (date) WHERE (archived_at IS NULL);


--
-- Name: idx_attendance_emp_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_attendance_emp_date ON public.attendance USING btree (emp_id, date);


--
-- Name: idx_attendance_flags_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_attendance_flags_emp ON public.attendance_flags USING btree (emp_id);


--
-- Name: idx_attendance_flags_month; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_attendance_flags_month ON public.attendance_flags USING btree (flag_month);


--
-- Name: idx_attendance_flags_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_attendance_flags_status ON public.attendance_flags USING btree (review_status);


--
-- Name: idx_attendance_statuses_code; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_attendance_statuses_code ON public.attendance_statuses USING btree (code);


--
-- Name: idx_attendance_statuses_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_attendance_statuses_name ON public.attendance_statuses USING btree (lower((name)::text));


--
-- Name: idx_audit_logs_timestamp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_logs_timestamp ON public.audit_logs USING btree ("timestamp");


--
-- Name: idx_audit_trail_action; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_trail_action ON public.audit_trail USING btree (action);


--
-- Name: idx_audit_trail_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_trail_created_at ON public.audit_trail USING btree (created_at DESC);


--
-- Name: idx_audit_trail_emp_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_trail_emp_id ON public.audit_trail USING btree (emp_id);


--
-- Name: idx_audit_trail_entity; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_trail_entity ON public.audit_trail USING btree (entity_type, entity_id);


--
-- Name: idx_audit_trail_performed; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_trail_performed ON public.audit_trail USING btree (performed_by);


--
-- Name: idx_biometric_punches_emp_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_biometric_punches_emp_date ON public.biometric_punches_raw USING btree (emp_id, punch_date);


--
-- Name: idx_biometric_punches_raw_emp_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_biometric_punches_raw_emp_date ON public.biometric_punches_raw USING btree (emp_id, punch_date);


--
-- Name: idx_biometric_punches_raw_unmapped; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_biometric_punches_raw_unmapped ON public.biometric_punches_raw USING btree (workno) WHERE (emp_id IS NULL);


--
-- Name: idx_biometric_punches_unmapped; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_biometric_punches_unmapped ON public.biometric_punches_raw USING btree (workno) WHERE (emp_id IS NULL);


--
-- Name: idx_cases_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cases_emp ON public.administrative_cases USING btree (emp_id);


--
-- Name: idx_cases_filed; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cases_filed ON public.administrative_cases USING btree (filed_date);


--
-- Name: idx_cases_severity; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cases_severity ON public.administrative_cases USING btree (severity);


--
-- Name: idx_cases_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cases_status ON public.administrative_cases USING btree (status);


--
-- Name: idx_cases_type_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cases_type_id ON public.administrative_cases USING btree (case_type_id);


--
-- Name: idx_credential_uploads_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_credential_uploads_emp ON public.credential_uploads USING btree (emp_id);


--
-- Name: idx_credential_uploads_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_credential_uploads_status ON public.credential_uploads USING btree (verification_status);


--
-- Name: idx_credential_uploads_training; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_credential_uploads_training ON public.credential_uploads USING btree (training_id);


--
-- Name: idx_cto_balances_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cto_balances_emp ON public.cto_balances USING btree (emp_id);


--
-- Name: idx_cto_requests_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cto_requests_emp ON public.cto_requests USING btree (emp_id);


--
-- Name: idx_cto_requests_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cto_requests_status ON public.cto_requests USING btree (status);


--
-- Name: idx_deduction_types_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_deduction_types_active ON public.deduction_types USING btree (is_active);


--
-- Name: idx_deduction_types_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_deduction_types_category ON public.deduction_types USING btree (category);


--
-- Name: idx_deduction_types_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_deduction_types_code ON public.deduction_types USING btree (deduction_code);


--
-- Name: idx_divisions_department; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_divisions_department ON public.divisions USING btree (department_id);


--
-- Name: idx_doc_access_log_doc; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_doc_access_log_doc ON public.document_access_log USING btree (document_id);


--
-- Name: idx_doc_access_log_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_doc_access_log_user ON public.document_access_log USING btree (accessed_by);


--
-- Name: idx_domain_outbox_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_domain_outbox_pending ON public.domain_outbox USING btree (available_at, id) WHERE (published_at IS NULL);


--
-- Name: idx_dtr_correction_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dtr_correction_emp ON public.dtr_corrections USING btree (emp_id);


--
-- Name: idx_dtr_correction_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dtr_correction_status ON public.dtr_corrections USING btree (status);


--
-- Name: idx_dtr_corrections_attendance; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dtr_corrections_attendance ON public.dtr_corrections USING btree (attendance_id);


--
-- Name: idx_earning_types_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_earning_types_active ON public.earning_types USING btree (is_active);


--
-- Name: idx_earning_types_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_earning_types_code ON public.earning_types USING btree (earning_code);


--
-- Name: idx_email_verification_token; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_verification_token ON public.email_verification_tokens USING btree (token);


--
-- Name: idx_emp_deductions_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_deductions_emp ON public.employee_deductions USING btree (emp_id);


--
-- Name: idx_emp_deductions_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_deductions_status ON public.employee_deductions USING btree (status);


--
-- Name: idx_emp_docs_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_docs_emp ON public.employee_documents USING btree (emp_id);


--
-- Name: idx_emp_docs_folder_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_docs_folder_active ON public.employee_documents USING btree (emp_id, subfolder_slot, upload_date DESC) WHERE (archived_at IS NULL);


--
-- Name: idx_emp_docs_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_docs_type ON public.employee_documents USING btree (document_type);


--
-- Name: idx_emp_earnings_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_earnings_emp ON public.employee_earnings USING btree (emp_id);


--
-- Name: idx_emp_earnings_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_earnings_status ON public.employee_earnings USING btree (status);


--
-- Name: idx_emp_shifts_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_shifts_date ON public.employee_shifts USING btree (effective_date);


--
-- Name: idx_emp_shifts_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_shifts_emp ON public.employee_shifts USING btree (emp_id);


--
-- Name: idx_employee_deductions_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_employee_deductions_type ON public.employee_deductions USING btree (deduction_type_id);


--
-- Name: idx_employee_documents_pds_proof; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_employee_documents_pds_proof ON public.employee_documents USING btree (emp_id, subfolder_slot, pds_entry_key) WHERE ((archived_at IS NULL) AND (pds_entry_key IS NOT NULL));


--
-- Name: idx_employee_earnings_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_employee_earnings_type ON public.employee_earnings USING btree (earning_type_id);


--
-- Name: idx_employee_shifts_shift; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_employee_shifts_shift ON public.employee_shifts USING btree (shift_id);


--
-- Name: idx_employees_deployed_department; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_employees_deployed_department ON public.employees USING btree (deployed_department_id);


--
-- Name: idx_employees_deployed_division; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_employees_deployed_division ON public.employees USING btree (deployed_division_id);


--
-- Name: idx_employees_deployed_sub_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_employees_deployed_sub_unit ON public.employees USING btree (deployed_sub_unit_id);


--
-- Name: idx_employees_official_department; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_employees_official_department ON public.employees USING btree (official_department_id);


--
-- Name: idx_employees_official_division; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_employees_official_division ON public.employees USING btree (official_division_id);


--
-- Name: idx_employees_position; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_employees_position ON public.employees USING btree (position_id);


--
-- Name: idx_employees_promotion_points; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_employees_promotion_points ON public.employees USING btree (promotion_points DESC);


--
-- Name: idx_employees_salary_grade; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_employees_salary_grade ON public.employees USING btree (salary_grade_id);


--
-- Name: idx_employees_step; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_employees_step ON public.employees USING btree (step);


--
-- Name: idx_employees_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_employees_type ON public.employees USING btree (employee_type);


--
-- Name: idx_employment_actions_due; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_employment_actions_due ON public.employment_actions USING btree (apply_on, id) WHERE ((status)::text = 'SCHEDULED'::text);


--
-- Name: idx_employment_actions_employee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_employment_actions_employee ON public.employment_actions USING btree (emp_id, created_at DESC);


--
-- Name: idx_employment_history_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_employment_history_date ON public.employment_history USING btree (effective_date DESC);


--
-- Name: idx_employment_history_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_employment_history_emp ON public.employment_history USING btree (emp_id);


--
-- Name: idx_employment_history_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_employment_history_type ON public.employment_history USING btree (change_type);


--
-- Name: idx_external_leave_dates; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_external_leave_dates ON public.external_leave_records USING btree (start_date, end_date);


--
-- Name: idx_external_leave_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_external_leave_emp ON public.external_leave_records USING btree (emp_id);


--
-- Name: idx_external_leave_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_external_leave_status ON public.external_leave_records USING btree (status);


--
-- Name: idx_holidays_calendar_key; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_holidays_calendar_key ON public.holidays USING btree (calendar_key);


--
-- Name: idx_holidays_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_holidays_date ON public.holidays USING btree (holiday_date);


--
-- Name: idx_holidays_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_holidays_type ON public.holidays USING btree (holiday_type);


--
-- Name: idx_leave_credit_ledger_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_leave_credit_ledger_emp ON public.leave_credit_ledger USING btree (emp_id, created_at);


--
-- Name: idx_leave_requests_dates; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_leave_requests_dates ON public.leave_requests USING btree (start_date, end_date);


--
-- Name: idx_leave_requests_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_leave_requests_emp ON public.leave_requests USING btree (emp_id);


--
-- Name: idx_leave_requests_emp_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_leave_requests_emp_status ON public.leave_requests USING btree (emp_id, status);


--
-- Name: idx_leave_requests_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_leave_requests_status ON public.leave_requests USING btree (status);


--
-- Name: idx_licenses_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_licenses_emp ON public.employee_licenses USING btree (emp_id);


--
-- Name: idx_licenses_expiration; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_licenses_expiration ON public.employee_licenses USING btree (expiration_date);


--
-- Name: idx_licenses_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_licenses_status ON public.employee_licenses USING btree (status);


--
-- Name: idx_migration_log_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_migration_log_date ON public.migration_log USING btree (migration_date);


--
-- Name: idx_migration_log_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_migration_log_emp ON public.migration_log USING btree (emp_id);


--
-- Name: idx_notifications_inbox; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notifications_inbox ON public.notifications USING btree (emp_id, is_read, created_at DESC) WHERE (dismissed_at IS NULL);


--
-- Name: idx_onboarding_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_onboarding_emp ON public.onboarding_tasks USING btree (emp_id);


--
-- Name: idx_overtime_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_overtime_date ON public.overtime_requests USING btree (overtime_date);


--
-- Name: idx_overtime_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_overtime_emp ON public.overtime_requests USING btree (emp_id);


--
-- Name: idx_overtime_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_overtime_status ON public.overtime_requests USING btree (status);


--
-- Name: idx_pass_slips_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pass_slips_date ON public.pass_slips USING btree (date);


--
-- Name: idx_pass_slips_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pass_slips_emp ON public.pass_slips USING btree (emp_id);


--
-- Name: idx_password_reset_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_password_reset_emp ON public.password_reset_tokens USING btree (emp_id);


--
-- Name: idx_password_reset_token; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_password_reset_token ON public.password_reset_tokens USING btree (token);


--
-- Name: idx_payroll_adj_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payroll_adj_emp ON public.payroll_adjustments USING btree (emp_id);


--
-- Name: idx_payroll_adj_payroll; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payroll_adj_payroll ON public.payroll_adjustments USING btree (payroll_id);


--
-- Name: idx_payroll_adjustments_earning_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payroll_adjustments_earning_type ON public.payroll_adjustments USING btree (earning_type_id);


--
-- Name: idx_payroll_archived; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payroll_archived ON public.payroll_records USING btree (is_archived);


--
-- Name: idx_payroll_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payroll_emp ON public.payroll_records USING btree (emp_id);


--
-- Name: idx_payroll_period; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payroll_period ON public.payroll_records USING btree (period_start, period_end);


--
-- Name: idx_payroll_records_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payroll_records_active ON public.payroll_records USING btree (payroll_id) WHERE (archived_at IS NULL);


--
-- Name: idx_payroll_schedules_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payroll_schedules_date ON public.payroll_schedules USING btree (payment_date);


--
-- Name: idx_payroll_schedules_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payroll_schedules_type ON public.payroll_schedules USING btree (employee_type);


--
-- Name: idx_payroll_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payroll_status ON public.payroll_records USING btree (status);


--
-- Name: idx_performance_reviews_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_performance_reviews_date ON public.performance_reviews USING btree (review_date DESC);


--
-- Name: idx_performance_reviews_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_performance_reviews_emp ON public.performance_reviews USING btree (emp_id);


--
-- Name: idx_plantilla_division; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plantilla_division ON public.plantilla_positions USING btree (plantilla_division_id);


--
-- Name: idx_plantilla_positions_dept_sub; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plantilla_positions_dept_sub ON public.plantilla_positions USING btree (plantilla_department_id, plantilla_sub_unit_id);


--
-- Name: idx_positions_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_positions_active ON public.positions USING btree (is_active);


--
-- Name: idx_positions_department; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_positions_department ON public.positions USING btree (department);


--
-- Name: idx_positions_employment_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_positions_employment_type ON public.positions USING btree (employment_type_id);


--
-- Name: idx_positions_reports_to; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_positions_reports_to ON public.positions USING btree (reports_to_position_id);


--
-- Name: idx_positions_salary_grade; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_positions_salary_grade ON public.positions USING btree (salary_grade_id);


--
-- Name: idx_promotion_calc_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_promotion_calc_date ON public.promotion_calculations USING btree (calculated_at DESC);


--
-- Name: idx_promotion_calc_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_promotion_calc_emp ON public.promotion_calculations USING btree (emp_id);


--
-- Name: idx_promotion_list_candidates_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_promotion_list_candidates_emp ON public.promotion_list_candidates USING btree (emp_id);


--
-- Name: idx_promotion_list_candidates_list; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_promotion_list_candidates_list ON public.promotion_list_candidates USING btree (list_id);


--
-- Name: idx_promotion_req_from_pos; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_promotion_req_from_pos ON public.promotion_requirements USING btree (from_position_id);


--
-- Name: idx_promotion_req_to_pos; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_promotion_req_to_pos ON public.promotion_requirements USING btree (to_position_id);


--
-- Name: idx_promotion_thresholds_dept; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_promotion_thresholds_dept ON public.promotion_thresholds USING btree (department);


--
-- Name: idx_promotion_thresholds_effective; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_promotion_thresholds_effective ON public.promotion_thresholds USING btree (effective_from, effective_to);


--
-- Name: idx_promotion_thresholds_position; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_promotion_thresholds_position ON public.promotion_thresholds USING btree (position_level);


--
-- Name: idx_recalc_queue_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_recalc_queue_emp ON public.recalculation_queue USING btree (emp_id);


--
-- Name: idx_recalc_queue_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_recalc_queue_status ON public.recalculation_queue USING btree (status, queued_at);


--
-- Name: idx_salary_grades_effective; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_salary_grades_effective ON public.salary_grades USING btree (effective_date);


--
-- Name: idx_salary_grades_grade; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_salary_grades_grade ON public.salary_grades USING btree (grade);


--
-- Name: idx_saln_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_saln_emp ON public.saln_records USING btree (emp_id);


--
-- Name: idx_saln_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_saln_status ON public.saln_records USING btree (status);


--
-- Name: idx_saln_year; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_saln_year ON public.saln_records USING btree (year);


--
-- Name: idx_sections_division; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sections_division ON public.sub_units USING btree (division_id);


--
-- Name: idx_shift_change_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_shift_change_emp ON public.shift_change_requests USING btree (emp_id);


--
-- Name: idx_shift_change_requests_requested_shift; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_shift_change_requests_requested_shift ON public.shift_change_requests USING btree (requested_shift_id);


--
-- Name: idx_shift_change_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_shift_change_status ON public.shift_change_requests USING btree (status);


--
-- Name: idx_shift_templates_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_shift_templates_active ON public.shift_templates USING btree (is_active);


--
-- Name: idx_shift_templates_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_shift_templates_code ON public.shift_templates USING btree (shift_code);


--
-- Name: idx_sub_units_division; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sub_units_division ON public.sub_units USING btree (division_id);


--
-- Name: idx_suspensions_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_suspensions_date ON public.work_suspensions USING btree (suspension_date);


--
-- Name: idx_tax_dist_emp_year; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tax_dist_emp_year ON public.tax_distributions USING btree (emp_id, tax_year);


--
-- Name: idx_tax_dist_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tax_dist_status ON public.tax_distributions USING btree (status);


--
-- Name: idx_training_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_emp ON public.training_records USING btree (emp_id);


--
-- Name: internal_reports_case_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX internal_reports_case_idx ON public.internal_reports USING btree (case_id);


--
-- Name: internal_reports_filer_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX internal_reports_filer_idx ON public.internal_reports USING btree (filed_by, created_at DESC);


--
-- Name: internal_reports_review_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX internal_reports_review_idx ON public.internal_reports USING btree (review_request_id);


--
-- Name: internal_reports_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX internal_reports_status_idx ON public.internal_reports USING btree (status, created_at);


--
-- Name: password_reset_requests_open_emp_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX password_reset_requests_open_emp_idx ON public.password_reset_requests USING btree (emp_id) WHERE ((status)::text = ANY (ARRAY[('Pending'::character varying)::text, ('Approved'::character varying)::text]));


--
-- Name: pds_records_data_gin_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX pds_records_data_gin_idx ON public.pds_records USING gin (data jsonb_path_ops);


--
-- Name: pds_records_employee_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX pds_records_employee_idx ON public.pds_records USING btree (emp_id, imported_at DESC) WHERE (emp_id IS NOT NULL);


--
-- Name: pds_records_name_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX pds_records_name_idx ON public.pds_records USING btree (surname, first_name);


--
-- Name: profile_photos_current_account; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX profile_photos_current_account ON public.profile_photos USING btree (emp_id) WHERE (archived_at IS NULL);


--
-- Name: uq_admin_case_types_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_admin_case_types_name ON public.administrative_case_types USING btree (lower(btrim((name)::text)));


--
-- Name: uq_biometric_punches_raw_dedupe; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_biometric_punches_raw_dedupe ON public.biometric_punches_raw USING btree (device_sn, workno, check_time_utc, check_type);


--
-- Name: uq_division_department; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_division_department ON public.divisions USING btree (id, department_id);


--
-- Name: uq_employee_licenses_pds_eligibility; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_employee_licenses_pds_eligibility ON public.employee_licenses USING btree (emp_id, pds_eligibility_id) WHERE ((pds_eligibility_id IS NOT NULL) AND (archived_at IS NULL));


--
-- Name: uq_employee_plantilla; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_employee_plantilla ON public.employees USING btree (plantilla_id) WHERE (plantilla_id IS NOT NULL);


--
-- Name: uq_employment_actions_scheduled_employee; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_employment_actions_scheduled_employee ON public.employment_actions USING btree (emp_id) WHERE ((status)::text = 'SCHEDULED'::text);


--
-- Name: uq_employment_actions_scheduled_seat; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_employment_actions_scheduled_seat ON public.employment_actions USING btree (target_plantilla_id) WHERE (((status)::text = 'SCHEDULED'::text) AND ((action_type)::text = 'PROMOTION'::text));


--
-- Name: uq_notifications_dedupe; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_notifications_dedupe ON public.notifications USING btree (emp_id, dedupe_key) WHERE (dedupe_key IS NOT NULL);


--
-- Name: uq_plantilla_item_code; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_plantilla_item_code ON public.plantilla_positions USING btree (item_code) WHERE (item_code IS NOT NULL);


--
-- Name: uq_plantilla_uncoded_item_number; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_plantilla_uncoded_item_number ON public.plantilla_positions USING btree (item_number) WHERE (item_code IS NULL);


--
-- Name: uq_sections_dept_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_sections_dept_name ON public.sub_units USING btree (department_id, name) WHERE (division_id IS NULL);


--
-- Name: uq_sections_division_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_sections_division_name ON public.sub_units USING btree (division_id, name) WHERE (division_id IS NOT NULL);


--
-- Name: uq_sub_unit_department; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_sub_unit_department ON public.sub_units USING btree (id, department_id);


--
-- Name: uq_sub_unit_division; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_sub_unit_division ON public.sub_units USING btree (id, division_id);


--
-- Name: uq_sub_units_dept_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_sub_units_dept_name ON public.sub_units USING btree (department_id, name) WHERE (division_id IS NULL);


--
-- Name: uq_sub_units_division_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_sub_units_division_name ON public.sub_units USING btree (division_id, name) WHERE (division_id IS NOT NULL);


--
-- Name: announcement_reads hris_live_refresh; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER hris_live_refresh AFTER INSERT OR DELETE OR UPDATE ON public.announcement_reads FOR EACH ROW EXECUTE FUNCTION public.hris_live_refresh_signal('announcement-reads');


--
-- Name: announcements hris_live_refresh; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER hris_live_refresh AFTER INSERT OR DELETE OR UPDATE ON public.announcements FOR EACH ROW EXECUTE FUNCTION public.hris_live_refresh_signal('announcements');


--
-- Name: compliance_review_requests hris_live_refresh; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER hris_live_refresh AFTER INSERT OR DELETE OR UPDATE ON public.compliance_review_requests FOR EACH ROW EXECUTE FUNCTION public.hris_live_refresh_signal('compliance-review');


--
-- Name: dtr_corrections hris_live_refresh; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER hris_live_refresh AFTER INSERT OR DELETE OR UPDATE ON public.dtr_corrections FOR EACH ROW EXECUTE FUNCTION public.hris_live_refresh_signal('dtr');


--
-- Name: internal_reports hris_live_refresh; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER hris_live_refresh AFTER INSERT OR DELETE OR UPDATE ON public.internal_reports FOR EACH ROW EXECUTE FUNCTION public.hris_live_refresh_signal('internal-reports');


--
-- Name: leave_requests hris_live_refresh; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER hris_live_refresh AFTER INSERT OR DELETE OR UPDATE ON public.leave_requests FOR EACH ROW EXECUTE FUNCTION public.hris_live_refresh_signal('leave');


--
-- Name: notifications hris_live_refresh; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER hris_live_refresh AFTER INSERT OR UPDATE ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.hris_live_refresh_signal('notifications');


--
-- Name: overtime_requests hris_live_refresh; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER hris_live_refresh AFTER INSERT OR DELETE OR UPDATE ON public.overtime_requests FOR EACH ROW EXECUTE FUNCTION public.hris_live_refresh_signal('overtime');


--
-- Name: pass_slips hris_live_refresh; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER hris_live_refresh AFTER INSERT OR DELETE OR UPDATE ON public.pass_slips FOR EACH ROW EXECUTE FUNCTION public.hris_live_refresh_signal('pass-slips');


--
-- Name: password_reset_requests hris_live_refresh; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER hris_live_refresh AFTER INSERT OR DELETE OR UPDATE ON public.password_reset_requests FOR EACH ROW EXECUTE FUNCTION public.hris_live_refresh_signal('password-resets');


--
-- Name: saln_records hris_live_refresh; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER hris_live_refresh AFTER INSERT OR DELETE OR UPDATE ON public.saln_records FOR EACH ROW EXECUTE FUNCTION public.hris_live_refresh_signal('saln');


--
-- Name: employees org_employee_after; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER org_employee_after AFTER INSERT OR DELETE OR UPDATE ON public.employees FOR EACH ROW EXECUTE FUNCTION public.org_sync_occupancy();


--
-- Name: employees org_employee_before; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER org_employee_before BEFORE INSERT OR UPDATE ON public.employees FOR EACH ROW EXECUTE FUNCTION public.org_sync_employee();


--
-- Name: plantilla_positions org_plantilla_after; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER org_plantilla_after AFTER UPDATE OF position_title, salary_grade, appointment_status, plantilla_department_id, plantilla_division_id ON public.plantilla_positions FOR EACH ROW WHEN ((((old.position_title)::text IS DISTINCT FROM (new.position_title)::text) OR (old.salary_grade IS DISTINCT FROM new.salary_grade) OR ((old.appointment_status)::text IS DISTINCT FROM (new.appointment_status)::text) OR (old.plantilla_department_id IS DISTINCT FROM new.plantilla_department_id) OR (old.plantilla_division_id IS DISTINCT FROM new.plantilla_division_id))) EXECUTE FUNCTION public.org_refresh_occupant();


--
-- Name: plantilla_positions org_plantilla_before; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER org_plantilla_before BEFORE INSERT OR UPDATE ON public.plantilla_positions FOR EACH ROW EXECUTE FUNCTION public.org_validate_plantilla();


--
-- Name: plantilla_positions org_plantilla_delete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER org_plantilla_delete BEFORE DELETE ON public.plantilla_positions FOR EACH ROW EXECUTE FUNCTION public.org_guard_plantilla_delete();


--
-- Name: sub_units org_sub_unit_move; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER org_sub_unit_move BEFORE UPDATE OF department_id, division_id ON public.sub_units FOR EACH ROW EXECUTE FUNCTION public.org_guard_sub_unit_move();


--
-- Name: employees trg_validate_employee_pds; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_validate_employee_pds BEFORE INSERT OR UPDATE OF pds, date_hired ON public.employees FOR EACH ROW EXECUTE FUNCTION public.validate_employee_pds();


--
-- Name: attendance trigger_dtr_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trigger_dtr_updated AFTER INSERT OR UPDATE ON public.attendance FOR EACH ROW EXECUTE FUNCTION public.queue_recalc_on_dtr_update();


--
-- Name: performance_reviews trigger_performance_review_added; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trigger_performance_review_added AFTER INSERT ON public.performance_reviews FOR EACH ROW EXECUTE FUNCTION public.queue_recalc_on_performance_review();


--
-- Name: training_records trigger_training_verified; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trigger_training_verified AFTER INSERT OR UPDATE ON public.training_records FOR EACH ROW EXECUTE FUNCTION public.queue_recalc_on_training_verified();


--
-- Name: administrative_case_types administrative_case_types_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.administrative_case_types
    ADD CONSTRAINT administrative_case_types_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.employees(emp_id);


--
-- Name: administrative_cases administrative_cases_case_type_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.administrative_cases
    ADD CONSTRAINT administrative_cases_case_type_id_fkey FOREIGN KEY (case_type_id) REFERENCES public.administrative_case_types(id);


--
-- Name: administrative_cases administrative_cases_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.administrative_cases
    ADD CONSTRAINT administrative_cases_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: administrative_cases administrative_cases_filed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.administrative_cases
    ADD CONSTRAINT administrative_cases_filed_by_fkey FOREIGN KEY (filed_by) REFERENCES public.employees(emp_id);


--
-- Name: administrative_cases administrative_cases_resolved_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.administrative_cases
    ADD CONSTRAINT administrative_cases_resolved_by_fkey FOREIGN KEY (resolved_by) REFERENCES public.employees(emp_id);


--
-- Name: announcement_reads announcement_reads_announcement_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.announcement_reads
    ADD CONSTRAINT announcement_reads_announcement_id_fkey FOREIGN KEY (announcement_id) REFERENCES public.announcements(id) ON DELETE CASCADE;


--
-- Name: announcement_reads announcement_reads_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.announcement_reads
    ADD CONSTRAINT announcement_reads_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: announcements announcements_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.announcements
    ADD CONSTRAINT announcements_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.employees(emp_id);


--
-- Name: attendance attendance_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance
    ADD CONSTRAINT attendance_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: attendance_flags attendance_flags_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_flags
    ADD CONSTRAINT attendance_flags_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: attendance_flags attendance_flags_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_flags
    ADD CONSTRAINT attendance_flags_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES public.employees(emp_id);


--
-- Name: attendance_simulation_sessions attendance_simulation_sessions_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_simulation_sessions
    ADD CONSTRAINT attendance_simulation_sessions_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id);


--
-- Name: biometric_punches_raw biometric_punches_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.biometric_punches_raw
    ADD CONSTRAINT biometric_punches_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE SET NULL;


--
-- Name: biometric_punches biometric_punches_emp_id_fkey1; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.biometric_punches
    ADD CONSTRAINT biometric_punches_emp_id_fkey1 FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE SET NULL;


--
-- Name: compliance_review_requests compliance_review_requests_internal_report_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.compliance_review_requests
    ADD CONSTRAINT compliance_review_requests_internal_report_id_fkey FOREIGN KEY (internal_report_id) REFERENCES public.internal_reports(id);


--
-- Name: credential_uploads credential_uploads_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.credential_uploads
    ADD CONSTRAINT credential_uploads_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: credential_uploads credential_uploads_training_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.credential_uploads
    ADD CONSTRAINT credential_uploads_training_id_fkey FOREIGN KEY (training_id) REFERENCES public.training_records(training_id);


--
-- Name: credential_uploads credential_uploads_verified_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.credential_uploads
    ADD CONSTRAINT credential_uploads_verified_by_fkey FOREIGN KEY (verified_by) REFERENCES public.employees(emp_id);


--
-- Name: cto_balances cto_balances_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cto_balances
    ADD CONSTRAINT cto_balances_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: cto_requests cto_requests_approved_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cto_requests
    ADD CONSTRAINT cto_requests_approved_by_fkey FOREIGN KEY (approved_by) REFERENCES public.employees(emp_id);


--
-- Name: cto_requests cto_requests_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cto_requests
    ADD CONSTRAINT cto_requests_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: divisions divisions_department_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.divisions
    ADD CONSTRAINT divisions_department_id_fkey FOREIGN KEY (department_id) REFERENCES public.departments(id) ON DELETE RESTRICT;


--
-- Name: document_access_log document_access_log_accessed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_access_log
    ADD CONSTRAINT document_access_log_accessed_by_fkey FOREIGN KEY (accessed_by) REFERENCES public.employees(emp_id);


--
-- Name: document_access_log document_access_log_document_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_access_log
    ADD CONSTRAINT document_access_log_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.employee_documents(id) ON DELETE CASCADE;


--
-- Name: dtr_corrections dtr_corrections_approved_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dtr_corrections
    ADD CONSTRAINT dtr_corrections_approved_by_fkey FOREIGN KEY (approved_by) REFERENCES public.employees(emp_id);


--
-- Name: dtr_corrections dtr_corrections_attendance_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dtr_corrections
    ADD CONSTRAINT dtr_corrections_attendance_id_fkey FOREIGN KEY (attendance_id) REFERENCES public.attendance(id);


--
-- Name: dtr_corrections dtr_corrections_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dtr_corrections
    ADD CONSTRAINT dtr_corrections_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: dtr_corrections dtr_corrections_filed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dtr_corrections
    ADD CONSTRAINT dtr_corrections_filed_by_fkey FOREIGN KEY (filed_by) REFERENCES public.employees(emp_id);


--
-- Name: email_verification_tokens email_verification_tokens_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_verification_tokens
    ADD CONSTRAINT email_verification_tokens_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.users(emp_id) ON DELETE CASCADE;


--
-- Name: employee_compliance_deadlines employee_compliance_deadlines_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_compliance_deadlines
    ADD CONSTRAINT employee_compliance_deadlines_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id);


--
-- Name: employee_deductions employee_deductions_deduction_type_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_deductions
    ADD CONSTRAINT employee_deductions_deduction_type_id_fkey FOREIGN KEY (deduction_type_id) REFERENCES public.deduction_types(id) ON DELETE CASCADE;


--
-- Name: employee_deductions employee_deductions_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_deductions
    ADD CONSTRAINT employee_deductions_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: employee_document_folders employee_document_folders_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_document_folders
    ADD CONSTRAINT employee_document_folders_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: employee_document_folders employee_document_folders_slot_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_document_folders
    ADD CONSTRAINT employee_document_folders_slot_fkey FOREIGN KEY (slot) REFERENCES public.document_subfolders(slot);


--
-- Name: employee_documents employee_documents_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_documents
    ADD CONSTRAINT employee_documents_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: employee_documents employee_documents_replaced_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_documents
    ADD CONSTRAINT employee_documents_replaced_by_fkey FOREIGN KEY (replaced_by) REFERENCES public.employee_documents(id);


--
-- Name: employee_documents employee_documents_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_documents
    ADD CONSTRAINT employee_documents_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES public.employees(emp_id);


--
-- Name: employee_earnings employee_earnings_earning_type_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_earnings
    ADD CONSTRAINT employee_earnings_earning_type_id_fkey FOREIGN KEY (earning_type_id) REFERENCES public.earning_types(id) ON DELETE CASCADE;


--
-- Name: employee_earnings employee_earnings_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_earnings
    ADD CONSTRAINT employee_earnings_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: employee_licenses employee_licenses_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_licenses
    ADD CONSTRAINT employee_licenses_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: employee_shifts employee_shifts_assigned_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_shifts
    ADD CONSTRAINT employee_shifts_assigned_by_fkey FOREIGN KEY (assigned_by) REFERENCES public.employees(emp_id);


--
-- Name: employee_shifts employee_shifts_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_shifts
    ADD CONSTRAINT employee_shifts_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: employee_shifts employee_shifts_shift_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_shifts
    ADD CONSTRAINT employee_shifts_shift_id_fkey FOREIGN KEY (shift_id) REFERENCES public.shift_templates(id);


--
-- Name: employees employees_deployed_department_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employees
    ADD CONSTRAINT employees_deployed_department_id_fkey FOREIGN KEY (deployed_department_id) REFERENCES public.departments(id) ON DELETE SET NULL;


--
-- Name: employees employees_deployed_division_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employees
    ADD CONSTRAINT employees_deployed_division_id_fkey FOREIGN KEY (deployed_division_id) REFERENCES public.divisions(id) ON DELETE SET NULL;


--
-- Name: employees employees_deployed_section_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employees
    ADD CONSTRAINT employees_deployed_section_id_fkey FOREIGN KEY (deployed_sub_unit_id) REFERENCES public.sub_units(id) ON DELETE SET NULL;


--
-- Name: employees employees_official_department_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employees
    ADD CONSTRAINT employees_official_department_id_fkey FOREIGN KEY (official_department_id) REFERENCES public.departments(id) ON DELETE SET NULL;


--
-- Name: employees employees_official_division_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employees
    ADD CONSTRAINT employees_official_division_id_fkey FOREIGN KEY (official_division_id) REFERENCES public.divisions(id) ON DELETE SET NULL;


--
-- Name: employees employees_plantilla_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employees
    ADD CONSTRAINT employees_plantilla_id_fkey FOREIGN KEY (plantilla_id) REFERENCES public.plantilla_positions(id) ON DELETE SET NULL;


--
-- Name: employees employees_position_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employees
    ADD CONSTRAINT employees_position_id_fkey FOREIGN KEY (position_id) REFERENCES public.positions(id) ON DELETE RESTRICT;


--
-- Name: employees employees_salary_grade_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employees
    ADD CONSTRAINT employees_salary_grade_id_fkey FOREIGN KEY (salary_grade_id) REFERENCES public.salary_grades(id) ON DELETE RESTRICT;


--
-- Name: employment_actions employment_actions_cancelled_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employment_actions
    ADD CONSTRAINT employment_actions_cancelled_by_fkey FOREIGN KEY (cancelled_by) REFERENCES public.employees(emp_id) ON DELETE SET NULL;


--
-- Name: employment_actions employment_actions_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employment_actions
    ADD CONSTRAINT employment_actions_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.employees(emp_id) ON DELETE SET NULL;


--
-- Name: employment_actions employment_actions_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employment_actions
    ADD CONSTRAINT employment_actions_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE RESTRICT;


--
-- Name: employment_actions employment_actions_target_plantilla_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employment_actions
    ADD CONSTRAINT employment_actions_target_plantilla_id_fkey FOREIGN KEY (target_plantilla_id) REFERENCES public.plantilla_positions(id) ON DELETE RESTRICT;


--
-- Name: employment_history employment_history_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employment_history
    ADD CONSTRAINT employment_history_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: employment_history employment_history_recorded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employment_history
    ADD CONSTRAINT employment_history_recorded_by_fkey FOREIGN KEY (recorded_by) REFERENCES public.employees(emp_id);


--
-- Name: external_leave_records external_leave_records_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.external_leave_records
    ADD CONSTRAINT external_leave_records_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: employees fk_employee_deployment_office; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employees
    ADD CONSTRAINT fk_employee_deployment_office FOREIGN KEY (deployed_division_id, deployed_department_id) REFERENCES public.divisions(id, department_id);


--
-- Name: employees fk_employee_deployment_sub_department; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employees
    ADD CONSTRAINT fk_employee_deployment_sub_department FOREIGN KEY (deployed_sub_unit_id, deployed_department_id) REFERENCES public.sub_units(id, department_id);


--
-- Name: employees fk_employee_deployment_sub_division; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employees
    ADD CONSTRAINT fk_employee_deployment_sub_division FOREIGN KEY (deployed_sub_unit_id, deployed_division_id) REFERENCES public.sub_units(id, division_id);


--
-- Name: employee_documents fk_employee_documents_folder; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_documents
    ADD CONSTRAINT fk_employee_documents_folder FOREIGN KEY (emp_id, subfolder_slot) REFERENCES public.employee_document_folders(emp_id, slot);


--
-- Name: plantilla_positions fk_plantilla_office; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plantilla_positions
    ADD CONSTRAINT fk_plantilla_office FOREIGN KEY (plantilla_division_id, plantilla_department_id) REFERENCES public.divisions(id, department_id);


--
-- Name: plantilla_positions fk_plantilla_sub_department; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plantilla_positions
    ADD CONSTRAINT fk_plantilla_sub_department FOREIGN KEY (plantilla_sub_unit_id, plantilla_department_id) REFERENCES public.sub_units(id, department_id);


--
-- Name: plantilla_positions fk_plantilla_sub_division; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plantilla_positions
    ADD CONSTRAINT fk_plantilla_sub_division FOREIGN KEY (plantilla_sub_unit_id, plantilla_division_id) REFERENCES public.sub_units(id, division_id);


--
-- Name: sub_units fk_sub_unit_office; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sub_units
    ADD CONSTRAINT fk_sub_unit_office FOREIGN KEY (division_id, department_id) REFERENCES public.divisions(id, department_id);


--
-- Name: holidays holidays_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.holidays
    ADD CONSTRAINT holidays_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.employees(emp_id);


--
-- Name: leave_balances leave_balances_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_balances
    ADD CONSTRAINT leave_balances_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: leave_credit_ledger leave_credit_ledger_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_credit_ledger
    ADD CONSTRAINT leave_credit_ledger_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id);


--
-- Name: leave_credit_ledger leave_credit_ledger_leave_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_credit_ledger
    ADD CONSTRAINT leave_credit_ledger_leave_request_id_fkey FOREIGN KEY (leave_request_id) REFERENCES public.leave_requests(id);


--
-- Name: leave_requests leave_requests_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_requests
    ADD CONSTRAINT leave_requests_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: leave_requests leave_requests_filed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_requests
    ADD CONSTRAINT leave_requests_filed_by_fkey FOREIGN KEY (filed_by) REFERENCES public.employees(emp_id);


--
-- Name: migration_log migration_log_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.migration_log
    ADD CONSTRAINT migration_log_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: notifications notifications_actor_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_actor_emp_id_fkey FOREIGN KEY (actor_emp_id) REFERENCES public.employees(emp_id);


--
-- Name: notifications notifications_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id);


--
-- Name: onboarding_tasks onboarding_tasks_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.onboarding_tasks
    ADD CONSTRAINT onboarding_tasks_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: overtime_requests overtime_requests_approved_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.overtime_requests
    ADD CONSTRAINT overtime_requests_approved_by_fkey FOREIGN KEY (approved_by) REFERENCES public.employees(emp_id);


--
-- Name: overtime_requests overtime_requests_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.overtime_requests
    ADD CONSTRAINT overtime_requests_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: pass_slips pass_slips_approved_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pass_slips
    ADD CONSTRAINT pass_slips_approved_by_fkey FOREIGN KEY (approved_by) REFERENCES public.employees(emp_id);


--
-- Name: pass_slips pass_slips_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pass_slips
    ADD CONSTRAINT pass_slips_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: password_change_challenges password_change_challenges_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_change_challenges
    ADD CONSTRAINT password_change_challenges_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.users(emp_id);


--
-- Name: password_reset_requests password_reset_requests_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_reset_requests
    ADD CONSTRAINT password_reset_requests_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.users(emp_id);


--
-- Name: password_reset_requests password_reset_requests_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_reset_requests
    ADD CONSTRAINT password_reset_requests_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES public.users(emp_id);


--
-- Name: password_reset_tokens password_reset_tokens_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_reset_tokens
    ADD CONSTRAINT password_reset_tokens_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: payroll_adjustments payroll_adjustments_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_adjustments
    ADD CONSTRAINT payroll_adjustments_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.employees(emp_id);


--
-- Name: payroll_adjustments payroll_adjustments_earning_type_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_adjustments
    ADD CONSTRAINT payroll_adjustments_earning_type_id_fkey FOREIGN KEY (earning_type_id) REFERENCES public.earning_types(id);


--
-- Name: payroll_adjustments payroll_adjustments_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_adjustments
    ADD CONSTRAINT payroll_adjustments_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: payroll_adjustments payroll_adjustments_payroll_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_adjustments
    ADD CONSTRAINT payroll_adjustments_payroll_id_fkey FOREIGN KEY (payroll_id) REFERENCES public.payroll_records(payroll_id) ON DELETE CASCADE;


--
-- Name: payroll_records payroll_records_archived_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_records
    ADD CONSTRAINT payroll_records_archived_by_fkey FOREIGN KEY (archived_by) REFERENCES public.employees(emp_id);


--
-- Name: payroll_records payroll_records_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_records
    ADD CONSTRAINT payroll_records_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: pds_records pds_records_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pds_records
    ADD CONSTRAINT pds_records_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id);


--
-- Name: performance_reviews performance_reviews_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.performance_reviews
    ADD CONSTRAINT performance_reviews_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: performance_reviews performance_reviews_reviewer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.performance_reviews
    ADD CONSTRAINT performance_reviews_reviewer_id_fkey FOREIGN KEY (reviewer_id) REFERENCES public.employees(emp_id);


--
-- Name: plantilla_positions plantilla_positions_plantilla_department_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plantilla_positions
    ADD CONSTRAINT plantilla_positions_plantilla_department_id_fkey FOREIGN KEY (plantilla_department_id) REFERENCES public.departments(id) ON DELETE RESTRICT;


--
-- Name: plantilla_positions plantilla_positions_plantilla_division_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plantilla_positions
    ADD CONSTRAINT plantilla_positions_plantilla_division_id_fkey FOREIGN KEY (plantilla_division_id) REFERENCES public.divisions(id) ON DELETE RESTRICT;


--
-- Name: plantilla_positions plantilla_positions_plantilla_sub_unit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plantilla_positions
    ADD CONSTRAINT plantilla_positions_plantilla_sub_unit_id_fkey FOREIGN KEY (plantilla_sub_unit_id) REFERENCES public.sub_units(id) ON DELETE RESTRICT;


--
-- Name: positions positions_employment_type_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.positions
    ADD CONSTRAINT positions_employment_type_id_fkey FOREIGN KEY (employment_type_id) REFERENCES public.employment_types(id);


--
-- Name: positions positions_reports_to_position_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.positions
    ADD CONSTRAINT positions_reports_to_position_id_fkey FOREIGN KEY (reports_to_position_id) REFERENCES public.positions(id) ON DELETE SET NULL;


--
-- Name: positions positions_salary_grade_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.positions
    ADD CONSTRAINT positions_salary_grade_id_fkey FOREIGN KEY (salary_grade_id) REFERENCES public.salary_grades(id) ON DELETE RESTRICT;


--
-- Name: profile_photos profile_photos_archived_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profile_photos
    ADD CONSTRAINT profile_photos_archived_by_fkey FOREIGN KEY (archived_by) REFERENCES public.users(emp_id);


--
-- Name: profile_photos profile_photos_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profile_photos
    ADD CONSTRAINT profile_photos_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.users(emp_id);


--
-- Name: promotion_calculations promotion_calculations_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_calculations
    ADD CONSTRAINT promotion_calculations_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: promotion_list_candidates promotion_list_candidates_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_list_candidates
    ADD CONSTRAINT promotion_list_candidates_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: promotion_list_candidates promotion_list_candidates_list_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_list_candidates
    ADD CONSTRAINT promotion_list_candidates_list_id_fkey FOREIGN KEY (list_id) REFERENCES public.promotion_lists(list_id) ON DELETE CASCADE;


--
-- Name: promotion_lists promotion_lists_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_lists
    ADD CONSTRAINT promotion_lists_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.employees(emp_id);


--
-- Name: promotion_requirements promotion_requirements_from_position_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_requirements
    ADD CONSTRAINT promotion_requirements_from_position_id_fkey FOREIGN KEY (from_position_id) REFERENCES public.positions(id) ON DELETE CASCADE;


--
-- Name: promotion_requirements promotion_requirements_to_position_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_requirements
    ADD CONSTRAINT promotion_requirements_to_position_id_fkey FOREIGN KEY (to_position_id) REFERENCES public.positions(id) ON DELETE CASCADE;


--
-- Name: promotion_thresholds promotion_thresholds_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_thresholds
    ADD CONSTRAINT promotion_thresholds_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.employees(emp_id);


--
-- Name: recalculation_queue recalculation_queue_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recalculation_queue
    ADD CONSTRAINT recalculation_queue_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: saln_records saln_records_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saln_records
    ADD CONSTRAINT saln_records_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: saln_records saln_records_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saln_records
    ADD CONSTRAINT saln_records_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES public.employees(emp_id);


--
-- Name: sub_units sections_department_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sub_units
    ADD CONSTRAINT sections_department_id_fkey FOREIGN KEY (department_id) REFERENCES public.departments(id) ON DELETE RESTRICT;


--
-- Name: sub_units sections_division_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sub_units
    ADD CONSTRAINT sections_division_id_fkey FOREIGN KEY (division_id) REFERENCES public.divisions(id) ON DELETE RESTRICT;


--
-- Name: shift_change_requests shift_change_requests_approved_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shift_change_requests
    ADD CONSTRAINT shift_change_requests_approved_by_fkey FOREIGN KEY (approved_by) REFERENCES public.employees(emp_id);


--
-- Name: shift_change_requests shift_change_requests_current_shift_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shift_change_requests
    ADD CONSTRAINT shift_change_requests_current_shift_id_fkey FOREIGN KEY (current_shift_id) REFERENCES public.shift_templates(id);


--
-- Name: shift_change_requests shift_change_requests_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shift_change_requests
    ADD CONSTRAINT shift_change_requests_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: shift_change_requests shift_change_requests_requested_shift_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shift_change_requests
    ADD CONSTRAINT shift_change_requests_requested_shift_id_fkey FOREIGN KEY (requested_shift_id) REFERENCES public.shift_templates(id);


--
-- Name: tax_distributions tax_distributions_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tax_distributions
    ADD CONSTRAINT tax_distributions_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: training_records training_records_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_records
    ADD CONSTRAINT training_records_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: users users_emp_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_emp_id_fkey FOREIGN KEY (emp_id) REFERENCES public.employees(emp_id) ON DELETE CASCADE;


--
-- Name: work_suspensions work_suspensions_announced_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.work_suspensions
    ADD CONSTRAINT work_suspensions_announced_by_fkey FOREIGN KEY (announced_by) REFERENCES public.employees(emp_id);


--
-- PostgreSQL database dump complete
--

\unrestrict PSqUko0DPVmCERuP6BSdgbT8xR9gYp4LZAzkXnPwXbldkUTEAGNVLpPoGp2CTpD

