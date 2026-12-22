--
-- PostgreSQL database dump
--

\restrict QT4aJggAdGaIjr7FvPx1hbgAzPhA2BhHmv8QceGYbD9lYGC8ZaHpBLva4IUojP2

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
-- Name: uuid-ossp; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA public;


--
-- Name: EXTENSION "uuid-ossp"; Type: COMMENT; Schema: -; Owner: 
--

COMMENT ON EXTENSION "uuid-ossp" IS 'generate universally unique identifiers (UUIDs)';


--
-- Name: set_updated_at(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;


ALTER FUNCTION public.set_updated_at() OWNER TO postgres;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: alerts; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.alerts (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    emergency_id uuid NOT NULL,
    signal_id uuid NOT NULL,
    cop_id uuid,
    ambulance_id uuid NOT NULL,
    status character varying(20) DEFAULT 'sent'::character varying NOT NULL,
    eta_minutes numeric(8,2),
    sent_at timestamp with time zone DEFAULT now() NOT NULL,
    acknowledged_at timestamp with time zone,
    cleared_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT alerts_status_check CHECK (((status)::text = ANY ((ARRAY['sent'::character varying, 'acknowledged'::character varying, 'cleared'::character varying, 'missed'::character varying])::text[])))
);


ALTER TABLE public.alerts OWNER TO postgres;

--
-- Name: ambulances; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.ambulances (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    unit_number character varying(50) NOT NULL,
    driver_id uuid,
    vehicle_number character varying(50) NOT NULL,
    status character varying(20) DEFAULT 'standby'::character varying NOT NULL,
    current_lat numeric(10,8),
    current_lng numeric(11,8),
    last_seen timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ambulances_status_check CHECK (((status)::text = ANY ((ARRAY['standby'::character varying, 'en_route'::character varying, 'emergency'::character varying, 'arrived'::character varying, 'offline'::character varying])::text[])))
);


ALTER TABLE public.ambulances OWNER TO postgres;

--
-- Name: emergencies; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.emergencies (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    ambulance_id uuid NOT NULL,
    driver_id uuid NOT NULL,
    origin_lat numeric(10,8) NOT NULL,
    origin_lng numeric(11,8) NOT NULL,
    origin_label character varying(255),
    destination_lat numeric(10,8) NOT NULL,
    destination_lng numeric(11,8) NOT NULL,
    destination_label character varying(255),
    status character varying(20) DEFAULT 'active'::character varying NOT NULL,
    selected_route jsonb,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    completed_at timestamp with time zone,
    total_time_mins numeric(8,2),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT emergencies_status_check CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'completed'::character varying, 'cancelled'::character varying])::text[])))
);


ALTER TABLE public.emergencies OWNER TO postgres;

--
-- Name: location_history; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.location_history (
    id bigint NOT NULL,
    ambulance_id uuid NOT NULL,
    emergency_id uuid,
    lat numeric(10,8) NOT NULL,
    lng numeric(11,8) NOT NULL,
    recorded_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.location_history OWNER TO postgres;

--
-- Name: location_history_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.location_history_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.location_history_id_seq OWNER TO postgres;

--
-- Name: location_history_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.location_history_id_seq OWNED BY public.location_history.id;


--
-- Name: refresh_tokens; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.refresh_tokens (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    user_id uuid NOT NULL,
    token text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.refresh_tokens OWNER TO postgres;

--
-- Name: routes; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.routes (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    emergency_id uuid NOT NULL,
    route_label character varying(150) NOT NULL,
    via_label character varying(255),
    distance_km numeric(8,2),
    eta_minutes numeric(8,2),
    ai_confidence numeric(5,2),
    signals_total integer,
    signals_cleared integer DEFAULT 0,
    polyline text,
    is_selected boolean DEFAULT false NOT NULL,
    computed_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.routes OWNER TO postgres;

--
-- Name: traffic_signals; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.traffic_signals (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    junction_name character varying(200) NOT NULL,
    area character varying(150),
    city character varying(100) DEFAULT 'Hyderabad'::character varying NOT NULL,
    lat numeric(10,8) NOT NULL,
    lng numeric(11,8) NOT NULL,
    assigned_cop_id uuid,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.traffic_signals OWNER TO postgres;

--
-- Name: users; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.users (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    badge_id character varying(50) NOT NULL,
    name character varying(150) NOT NULL,
    phone character varying(20) NOT NULL,
    password_hash text NOT NULL,
    role character varying(20) NOT NULL,
    fcm_token text,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT users_role_check CHECK (((role)::text = ANY ((ARRAY['driver'::character varying, 'police'::character varying, 'admin'::character varying])::text[])))
);


ALTER TABLE public.users OWNER TO postgres;

--
-- Name: location_history id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.location_history ALTER COLUMN id SET DEFAULT nextval('public.location_history_id_seq'::regclass);


--
-- Data for Name: alerts; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.alerts (id, emergency_id, signal_id, cop_id, ambulance_id, status, eta_minutes, sent_at, acknowledged_at, cleared_at, created_at, updated_at) FROM stdin;
27186406-2f57-489e-a32c-22cf2268b9cf	2bde1d0a-c999-410f-8553-c3a5467a51cb	a30bc8ed-5e39-46ed-a6b1-0a5fcfec212e	\N	59ba72c1-4544-4bc2-a132-73e64c8b213a	cleared	6.80	2026-11-08 11:47:22.901501+05:30	\N	2026-11-08 11:56:13.278783+05:30	2026-11-08 11:47:22.901501+05:30	2026-11-08 11:56:13.278783+05:30
a477de84-7ff1-40e8-b829-dd52cd1b43a3	2bde1d0a-c999-410f-8553-c3a5467a51cb	4b61bd19-0e11-45a0-b0e4-3076490104e4	\N	59ba72c1-4544-4bc2-a132-73e64c8b213a	cleared	6.80	2026-11-08 11:47:22.907841+05:30	\N	2026-11-08 11:56:13.278783+05:30	2026-11-08 11:47:22.907841+05:30	2026-11-08 11:56:13.278783+05:30
a9fb2fad-a453-4a86-94b3-ae2348d367a3	2bde1d0a-c999-410f-8553-c3a5467a51cb	ae6131e0-3b90-4d53-a453-52c545daa0c9	\N	59ba72c1-4544-4bc2-a132-73e64c8b213a	cleared	8.50	2026-11-08 11:47:22.912321+05:30	\N	2026-11-08 11:56:13.278783+05:30	2026-11-08 11:47:22.912321+05:30	2026-11-08 11:56:13.278783+05:30
f9fd2644-e65a-4345-bc1b-c4ee27e7c323	2bde1d0a-c999-410f-8553-c3a5467a51cb	b8026686-ab70-476c-8f97-80ccc0c962f6	\N	59ba72c1-4544-4bc2-a132-73e64c8b213a	cleared	9.90	2026-11-08 11:47:22.916872+05:30	\N	2026-11-08 11:56:13.278783+05:30	2026-11-08 11:47:22.916872+05:30	2026-11-08 11:56:13.278783+05:30
9b2067a0-b9c6-434e-b67d-25ead32e78e2	2bde1d0a-c999-410f-8553-c3a5467a51cb	5863ae58-b06e-46bc-9eea-1a399ad4e8b0	\N	59ba72c1-4544-4bc2-a132-73e64c8b213a	cleared	10.80	2026-11-08 11:47:22.920702+05:30	\N	2026-11-08 11:56:13.278783+05:30	2026-11-08 11:47:22.920702+05:30	2026-11-08 11:56:13.278783+05:30
97a22364-b4d3-494c-a5b3-ea321ef7fd51	2bde1d0a-c999-410f-8553-c3a5467a51cb	33b56acb-5ac3-4a16-81a4-f39cc2adef15	\N	59ba72c1-4544-4bc2-a132-73e64c8b213a	cleared	11.70	2026-11-08 11:47:22.924212+05:30	\N	2026-11-08 11:56:13.278783+05:30	2026-11-08 11:47:22.924212+05:30	2026-11-08 11:56:13.278783+05:30
4ee8dd59-f011-4b48-9a31-127467a1b496	2bde1d0a-c999-410f-8553-c3a5467a51cb	61f26339-bf85-4f65-b92c-dd14ca2989c9	\N	59ba72c1-4544-4bc2-a132-73e64c8b213a	cleared	11.90	2026-11-08 11:47:22.929304+05:30	\N	2026-11-08 11:56:13.278783+05:30	2026-11-08 11:47:22.929304+05:30	2026-11-08 11:56:13.278783+05:30
41ff1ab4-18e0-490b-a82b-ff557efa591a	2bde1d0a-c999-410f-8553-c3a5467a51cb	8b4b2191-7f83-4612-a0f1-a8a35db60731	\N	59ba72c1-4544-4bc2-a132-73e64c8b213a	cleared	15.90	2026-11-08 11:47:22.932734+05:30	\N	2026-11-08 11:56:13.278783+05:30	2026-11-08 11:47:22.932734+05:30	2026-11-08 11:56:13.278783+05:30
4ff4c5f5-970e-4c76-ad06-375a3f68b2a5	2bde1d0a-c999-410f-8553-c3a5467a51cb	308fd82c-040e-404f-b042-cfeec05f1a5a	\N	59ba72c1-4544-4bc2-a132-73e64c8b213a	cleared	27.10	2026-11-08 11:47:22.936585+05:30	\N	2026-11-08 11:56:13.278783+05:30	2026-11-08 11:47:22.936585+05:30	2026-11-08 11:56:13.278783+05:30
781bc864-55f9-4c93-b2ee-fd53341597ee	2bde1d0a-c999-410f-8553-c3a5467a51cb	905ac9f1-ef80-4df3-ad03-f4b7478833fa	\N	59ba72c1-4544-4bc2-a132-73e64c8b213a	cleared	27.80	2026-11-08 11:47:22.940124+05:30	\N	2026-11-08 11:56:13.278783+05:30	2026-11-08 11:47:22.940124+05:30	2026-11-08 11:56:13.278783+05:30
0f4fdb64-ff39-436a-a6f8-61f16d16a6aa	2bde1d0a-c999-410f-8553-c3a5467a51cb	1613489b-c15b-4342-b913-edabec13745e	d71fb810-fa33-4f83-98d9-63adb2098dc1	59ba72c1-4544-4bc2-a132-73e64c8b213a	cleared	268.00	2026-11-08 11:47:22.944982+05:30	\N	2026-11-08 11:56:13.278783+05:30	2026-11-08 11:47:22.944982+05:30	2026-11-08 11:56:13.278783+05:30
8596e226-3a9e-4af4-a558-14fa89eec241	b017efa0-e2dc-4955-817b-f912e528b3b5	a30bc8ed-5e39-46ed-a6b1-0a5fcfec212e	\N	59ba72c1-4544-4bc2-a132-73e64c8b213a	sent	6.80	2026-11-08 11:56:13.326625+05:30	\N	\N	2026-11-08 11:56:13.326625+05:30	2026-11-08 11:56:13.326625+05:30
54c6fac9-5965-4354-9d30-ccc2d0624f90	b017efa0-e2dc-4955-817b-f912e528b3b5	4b61bd19-0e11-45a0-b0e4-3076490104e4	\N	59ba72c1-4544-4bc2-a132-73e64c8b213a	sent	6.80	2026-11-08 11:56:13.332305+05:30	\N	\N	2026-11-08 11:56:13.332305+05:30	2026-11-08 11:56:13.332305+05:30
45146ebc-9bd3-4588-a4d9-5e2c9bace2f6	b017efa0-e2dc-4955-817b-f912e528b3b5	ae6131e0-3b90-4d53-a453-52c545daa0c9	\N	59ba72c1-4544-4bc2-a132-73e64c8b213a	sent	8.50	2026-11-08 11:56:13.336695+05:30	\N	\N	2026-11-08 11:56:13.336695+05:30	2026-11-08 11:56:13.336695+05:30
88a89de3-6339-4bb6-b895-8235e4f1fe8e	b017efa0-e2dc-4955-817b-f912e528b3b5	b8026686-ab70-476c-8f97-80ccc0c962f6	\N	59ba72c1-4544-4bc2-a132-73e64c8b213a	sent	9.90	2026-11-08 11:56:13.340318+05:30	\N	\N	2026-11-08 11:56:13.340318+05:30	2026-11-08 11:56:13.340318+05:30
95ad92d0-2a29-49cd-9819-cbe0241ed334	b017efa0-e2dc-4955-817b-f912e528b3b5	5863ae58-b06e-46bc-9eea-1a399ad4e8b0	\N	59ba72c1-4544-4bc2-a132-73e64c8b213a	sent	10.80	2026-11-08 11:56:13.345313+05:30	\N	\N	2026-11-08 11:56:13.345313+05:30	2026-11-08 11:56:13.345313+05:30
0fee4a41-1231-4b0d-bd62-a916114364cd	b017efa0-e2dc-4955-817b-f912e528b3b5	33b56acb-5ac3-4a16-81a4-f39cc2adef15	\N	59ba72c1-4544-4bc2-a132-73e64c8b213a	sent	11.70	2026-11-08 11:56:13.351316+05:30	\N	\N	2026-11-08 11:56:13.351316+05:30	2026-11-08 11:56:13.351316+05:30
c2fe38af-462b-4918-856c-d9fbcadefea6	b017efa0-e2dc-4955-817b-f912e528b3b5	61f26339-bf85-4f65-b92c-dd14ca2989c9	\N	59ba72c1-4544-4bc2-a132-73e64c8b213a	sent	11.90	2026-11-08 11:56:13.355606+05:30	\N	\N	2026-11-08 11:56:13.355606+05:30	2026-11-08 11:56:13.355606+05:30
ff5d708a-bd6b-4d67-a297-3f21f5ab2acd	b017efa0-e2dc-4955-817b-f912e528b3b5	8b4b2191-7f83-4612-a0f1-a8a35db60731	\N	59ba72c1-4544-4bc2-a132-73e64c8b213a	sent	15.90	2026-11-08 11:56:13.359119+05:30	\N	\N	2026-11-08 11:56:13.359119+05:30	2026-11-08 11:56:13.359119+05:30
adb376ef-2e10-4e49-8f3f-492540bacbea	b017efa0-e2dc-4955-817b-f912e528b3b5	308fd82c-040e-404f-b042-cfeec05f1a5a	\N	59ba72c1-4544-4bc2-a132-73e64c8b213a	sent	27.10	2026-11-08 11:56:13.363136+05:30	\N	\N	2026-11-08 11:56:13.363136+05:30	2026-11-08 11:56:13.363136+05:30
79032e49-acec-4e5e-a953-3c5124250833	b017efa0-e2dc-4955-817b-f912e528b3b5	905ac9f1-ef80-4df3-ad03-f4b7478833fa	\N	59ba72c1-4544-4bc2-a132-73e64c8b213a	sent	27.80	2026-11-08 11:56:13.367263+05:30	\N	\N	2026-11-08 11:56:13.367263+05:30	2026-11-08 11:56:13.367263+05:30
a73251ea-d8f7-4f05-8c83-4e7e197165e7	b017efa0-e2dc-4955-817b-f912e528b3b5	1613489b-c15b-4342-b913-edabec13745e	d71fb810-fa33-4f83-98d9-63adb2098dc1	59ba72c1-4544-4bc2-a132-73e64c8b213a	sent	268.00	2026-11-08 11:56:13.370624+05:30	\N	\N	2026-11-08 11:56:13.370624+05:30	2026-11-08 11:56:13.370624+05:30
\.


--
-- Data for Name: ambulances; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.ambulances (id, unit_number, driver_id, vehicle_number, status, current_lat, current_lng, last_seen, created_at, updated_at) FROM stdin;
59ba72c1-4544-4bc2-a132-73e64c8b213a	AMB-01	bb1c9838-828f-4674-b9e2-03901680361b	TS09EA1234	emergency	17.39340000	78.47060000	2026-11-08 12:03:34.25117+05:30	2026-11-08 11:33:55.302285+05:30	2026-11-08 12:03:34.25117+05:30
\.


--
-- Data for Name: emergencies; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.emergencies (id, ambulance_id, driver_id, origin_lat, origin_lng, origin_label, destination_lat, destination_lng, destination_label, status, selected_route, started_at, completed_at, total_time_mins, created_at, updated_at) FROM stdin;
2bde1d0a-c999-410f-8553-c3a5467a51cb	59ba72c1-4544-4bc2-a132-73e64c8b213a	bb1c9838-828f-4674-b9e2-03901680361b	17.39340000	78.47060000	Current Ambulance GPS	17.43260000	78.44820000	NIMS Hospital	cancelled	\N	2026-11-08 11:47:22.826934+05:30	\N	\N	2026-11-08 11:47:22.826934+05:30	2026-11-08 11:56:13.292055+05:30
b017efa0-e2dc-4955-817b-f912e528b3b5	59ba72c1-4544-4bc2-a132-73e64c8b213a	bb1c9838-828f-4674-b9e2-03901680361b	17.39340000	78.47060000	Current Ambulance GPS	17.98989700	79.59319040	MGM Government Hospital	active	\N	2026-11-08 11:56:13.298466+05:30	\N	\N	2026-11-08 11:56:13.298466+05:30	2026-11-08 11:56:13.298466+05:30
\.


--
-- Data for Name: location_history; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.location_history (id, ambulance_id, emergency_id, lat, lng, recorded_at) FROM stdin;
1	59ba72c1-4544-4bc2-a132-73e64c8b213a	2bde1d0a-c999-410f-8553-c3a5467a51cb	17.39340000	78.47060000	2026-11-08 11:47:25.984115+05:30
2	59ba72c1-4544-4bc2-a132-73e64c8b213a	2bde1d0a-c999-410f-8553-c3a5467a51cb	17.39340000	78.47060000	2026-11-08 11:47:28.971643+05:30
3	59ba72c1-4544-4bc2-a132-73e64c8b213a	2bde1d0a-c999-410f-8553-c3a5467a51cb	17.39340000	78.47060000	2026-11-08 11:47:31.976456+05:30
4	59ba72c1-4544-4bc2-a132-73e64c8b213a	2bde1d0a-c999-410f-8553-c3a5467a51cb	17.39340000	78.47060000	2026-11-08 11:47:34.970345+05:30
5	59ba72c1-4544-4bc2-a132-73e64c8b213a	2bde1d0a-c999-410f-8553-c3a5467a51cb	17.39340000	78.47060000	2026-11-08 11:47:37.977869+05:30
6	59ba72c1-4544-4bc2-a132-73e64c8b213a	2bde1d0a-c999-410f-8553-c3a5467a51cb	17.39340000	78.47060000	2026-11-08 11:47:40.982075+05:30
7	59ba72c1-4544-4bc2-a132-73e64c8b213a	2bde1d0a-c999-410f-8553-c3a5467a51cb	17.39340000	78.47060000	2026-11-08 11:47:43.97857+05:30
8	59ba72c1-4544-4bc2-a132-73e64c8b213a	2bde1d0a-c999-410f-8553-c3a5467a51cb	17.39340000	78.47060000	2026-11-08 11:47:46.981282+05:30
9	59ba72c1-4544-4bc2-a132-73e64c8b213a	2bde1d0a-c999-410f-8553-c3a5467a51cb	17.39340000	78.47060000	2026-11-08 11:47:49.983699+05:30
10	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:56:16.394651+05:30
11	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:56:19.391665+05:30
12	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:56:22.389572+05:30
13	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:56:25.397928+05:30
14	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:56:28.393396+05:30
15	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:56:32.193307+05:30
16	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:56:35.01399+05:30
17	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:56:38.19444+05:30
18	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:56:41.192519+05:30
19	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:56:44.187962+05:30
20	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:56:47.184971+05:30
21	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:56:50.188007+05:30
22	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:56:53.194838+05:30
23	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:56:56.194092+05:30
24	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:56:59.182717+05:30
25	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:57:02.193246+05:30
26	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:57:05.195127+05:30
27	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:57:08.183228+05:30
28	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:57:11.193661+05:30
29	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:57:14.18441+05:30
30	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:57:17.186732+05:30
31	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:57:20.187284+05:30
32	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:57:23.18673+05:30
33	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:57:26.185493+05:30
34	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:57:29.193202+05:30
35	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:57:32.185642+05:30
36	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:57:35.18766+05:30
37	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:58:34.279089+05:30
38	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 11:59:34.3795+05:30
39	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 12:00:34.290823+05:30
40	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 12:01:34.320766+05:30
41	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 12:02:34.284689+05:30
42	59ba72c1-4544-4bc2-a132-73e64c8b213a	b017efa0-e2dc-4955-817b-f912e528b3b5	17.39340000	78.47060000	2026-11-08 12:03:34.262356+05:30
\.


--
-- Data for Name: refresh_tokens; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.refresh_tokens (id, user_id, token, expires_at, created_at) FROM stdin;
b48345a2-6fd6-4ad4-a580-d669db00274a	bb1c9838-828f-4674-b9e2-03901680361b	e1425334-c15a-4028-8470-30b830e7df93	2026-12-08 11:46:55.207+05:30	2026-11-08 11:46:55.208807+05:30
\.


--
-- Data for Name: routes; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.routes (id, emergency_id, route_label, via_label, distance_km, eta_minutes, ai_confidence, signals_total, signals_cleared, polyline, is_selected, computed_at) FROM stdin;
\.


--
-- Data for Name: traffic_signals; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.traffic_signals (id, junction_name, area, city, lat, lng, assigned_cop_id, is_active, created_at, updated_at) FROM stdin;
33b56acb-5ac3-4a16-81a4-f39cc2adef15	Begumpet Junction	Begumpet	Hyderabad	17.44410000	78.45670000	\N	t	2026-11-08 10:16:02.109827+05:30	2026-11-08 10:16:02.109827+05:30
5863ae58-b06e-46bc-9eea-1a399ad4e8b0	Ameerpet Junction	Ameerpet	Hyderabad	17.43740000	78.44870000	\N	t	2026-11-08 10:16:02.109827+05:30	2026-11-08 10:16:02.109827+05:30
b8026686-ab70-476c-8f97-80ccc0c962f6	Punjagutta Junction	Punjagutta	Hyderabad	17.43260000	78.44820000	\N	t	2026-11-08 10:16:02.109827+05:30	2026-11-08 10:16:02.109827+05:30
ae6131e0-3b90-4d53-a453-52c545daa0c9	Somajiguda Junction	Somajiguda	Hyderabad	17.42900000	78.45540000	\N	t	2026-11-08 10:16:02.109827+05:30	2026-11-08 10:16:02.109827+05:30
308fd82c-040e-404f-b042-cfeec05f1a5a	KPHB Junction	Kukatpally	Hyderabad	17.49470000	78.39960000	\N	t	2026-11-08 10:16:02.109827+05:30	2026-11-08 10:16:02.109827+05:30
8b4b2191-7f83-4612-a0f1-a8a35db60731	Jubilee Hills Checkpost	Jubilee Hills	Hyderabad	17.43170000	78.40720000	\N	t	2026-11-08 10:16:02.109827+05:30	2026-11-08 10:16:02.109827+05:30
4b61bd19-0e11-45a0-b0e4-3076490104e4	Banjara Hills Road No 1	Banjara Hills	Hyderabad	17.41560000	78.44830000	\N	t	2026-11-08 10:16:02.109827+05:30	2026-11-08 10:16:02.109827+05:30
a30bc8ed-5e39-46ed-a6b1-0a5fcfec212e	Tank Bund Junction	Tank Bund	Hyderabad	17.42390000	78.47380000	\N	t	2026-11-08 10:16:02.109827+05:30	2026-11-08 10:16:02.109827+05:30
61f26339-bf85-4f65-b92c-dd14ca2989c9	Secunderabad Clock Tower	Secunderabad	Hyderabad	17.43990000	78.49830000	\N	t	2026-11-08 10:16:02.109827+05:30	2026-11-08 10:16:02.109827+05:30
905ac9f1-ef80-4df3-ad03-f4b7478833fa	Gachibowli Junction	Gachibowli	Hyderabad	17.44010000	78.34890000	\N	t	2026-11-08 10:16:02.109827+05:30	2026-11-08 10:16:02.109827+05:30
1613489b-c15b-4342-b913-edabec13745e	Test Junction	Warangal	Warangal	17.98333000	79.57366000	d71fb810-fa33-4f83-98d9-63adb2098dc1	t	2026-11-08 11:33:55.308936+05:30	2026-11-08 11:33:55.308936+05:30
\.


--
-- Data for Name: users; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.users (id, badge_id, name, phone, password_hash, role, fcm_token, is_active, created_at, updated_at) FROM stdin;
89dc9c77-1488-4ba4-8ef2-5843c06b51a0	ADMIN-01	Sai Kumar	9876543210	$2a$12$P8DtrYNdBUp92GMsn0178u8X5SXk1.qCNH9bGx7p6Qi4AJhB1G00y	admin	\N	t	2026-11-08 11:33:55.244214+05:30	2026-11-08 11:33:55.244214+05:30
d71fb810-fa33-4f83-98d9-63adb2098dc1	PC-RAVI	PC Ravi Kumar	9876543211	$2a$12$P8DtrYNdBUp92GMsn0178u8X5SXk1.qCNH9bGx7p6Qi4AJhB1G00y	police	\N	t	2026-11-08 11:33:55.275225+05:30	2026-11-08 11:33:55.275225+05:30
bb1c9838-828f-4674-b9e2-03901680361b	AMB-01	Driver Raju	9876543212	$2a$12$P8DtrYNdBUp92GMsn0178u8X5SXk1.qCNH9bGx7p6Qi4AJhB1G00y	driver	\N	t	2026-11-08 11:33:55.28011+05:30	2026-11-08 11:33:55.28011+05:30
\.


--
-- Name: location_history_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('public.location_history_id_seq', 42, true);


--
-- Name: alerts alerts_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.alerts
    ADD CONSTRAINT alerts_pkey PRIMARY KEY (id);


--
-- Name: ambulances ambulances_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.ambulances
    ADD CONSTRAINT ambulances_pkey PRIMARY KEY (id);


--
-- Name: ambulances ambulances_unit_number_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.ambulances
    ADD CONSTRAINT ambulances_unit_number_key UNIQUE (unit_number);


--
-- Name: emergencies emergencies_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.emergencies
    ADD CONSTRAINT emergencies_pkey PRIMARY KEY (id);


--
-- Name: location_history location_history_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.location_history
    ADD CONSTRAINT location_history_pkey PRIMARY KEY (id);


--
-- Name: refresh_tokens refresh_tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.refresh_tokens
    ADD CONSTRAINT refresh_tokens_pkey PRIMARY KEY (id);


--
-- Name: refresh_tokens refresh_tokens_token_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.refresh_tokens
    ADD CONSTRAINT refresh_tokens_token_key UNIQUE (token);


--
-- Name: routes routes_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.routes
    ADD CONSTRAINT routes_pkey PRIMARY KEY (id);


--
-- Name: traffic_signals traffic_signals_junction_name_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.traffic_signals
    ADD CONSTRAINT traffic_signals_junction_name_key UNIQUE (junction_name);


--
-- Name: traffic_signals traffic_signals_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.traffic_signals
    ADD CONSTRAINT traffic_signals_pkey PRIMARY KEY (id);


--
-- Name: users users_badge_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_badge_id_key UNIQUE (badge_id);


--
-- Name: users users_phone_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_phone_key UNIQUE (phone);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: idx_alerts_cop; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_alerts_cop ON public.alerts USING btree (cop_id);


--
-- Name: idx_alerts_emergency; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_alerts_emergency ON public.alerts USING btree (emergency_id);


--
-- Name: idx_alerts_status; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_alerts_status ON public.alerts USING btree (status);


--
-- Name: idx_ambulances_driver; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_ambulances_driver ON public.ambulances USING btree (driver_id);


--
-- Name: idx_emergencies_status; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_emergencies_status ON public.emergencies USING btree (status);


--
-- Name: idx_location_history_amb; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_location_history_amb ON public.location_history USING btree (ambulance_id);


--
-- Name: idx_signals_lat_lng; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_signals_lat_lng ON public.traffic_signals USING btree (lat, lng);


--
-- Name: idx_users_badge_id; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_users_badge_id ON public.users USING btree (badge_id);


--
-- Name: alerts trg_alerts_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_alerts_updated_at BEFORE UPDATE ON public.alerts FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: ambulances trg_ambulances_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_ambulances_updated_at BEFORE UPDATE ON public.ambulances FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: emergencies trg_emergencies_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_emergencies_updated_at BEFORE UPDATE ON public.emergencies FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: traffic_signals trg_traffic_signals_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_traffic_signals_updated_at BEFORE UPDATE ON public.traffic_signals FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: users trg_users_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: alerts alerts_ambulance_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.alerts
    ADD CONSTRAINT alerts_ambulance_id_fkey FOREIGN KEY (ambulance_id) REFERENCES public.ambulances(id) ON DELETE CASCADE;


--
-- Name: alerts alerts_cop_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.alerts
    ADD CONSTRAINT alerts_cop_id_fkey FOREIGN KEY (cop_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: alerts alerts_emergency_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.alerts
    ADD CONSTRAINT alerts_emergency_id_fkey FOREIGN KEY (emergency_id) REFERENCES public.emergencies(id) ON DELETE CASCADE;


--
-- Name: alerts alerts_signal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.alerts
    ADD CONSTRAINT alerts_signal_id_fkey FOREIGN KEY (signal_id) REFERENCES public.traffic_signals(id) ON DELETE CASCADE;


--
-- Name: ambulances ambulances_driver_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.ambulances
    ADD CONSTRAINT ambulances_driver_id_fkey FOREIGN KEY (driver_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: emergencies emergencies_ambulance_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.emergencies
    ADD CONSTRAINT emergencies_ambulance_id_fkey FOREIGN KEY (ambulance_id) REFERENCES public.ambulances(id) ON DELETE CASCADE;


--
-- Name: emergencies emergencies_driver_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.emergencies
    ADD CONSTRAINT emergencies_driver_id_fkey FOREIGN KEY (driver_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: location_history location_history_ambulance_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.location_history
    ADD CONSTRAINT location_history_ambulance_id_fkey FOREIGN KEY (ambulance_id) REFERENCES public.ambulances(id) ON DELETE CASCADE;


--
-- Name: location_history location_history_emergency_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.location_history
    ADD CONSTRAINT location_history_emergency_id_fkey FOREIGN KEY (emergency_id) REFERENCES public.emergencies(id) ON DELETE SET NULL;


--
-- Name: refresh_tokens refresh_tokens_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.refresh_tokens
    ADD CONSTRAINT refresh_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: routes routes_emergency_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.routes
    ADD CONSTRAINT routes_emergency_id_fkey FOREIGN KEY (emergency_id) REFERENCES public.emergencies(id) ON DELETE CASCADE;


--
-- Name: traffic_signals traffic_signals_assigned_cop_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.traffic_signals
    ADD CONSTRAINT traffic_signals_assigned_cop_id_fkey FOREIGN KEY (assigned_cop_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- PostgreSQL database dump complete
--

\unrestrict QT4aJggAdGaIjr7FvPx1hbgAzPhA2BhHmv8QceGYbD9lYGC8ZaHpBLva4IUojP2

